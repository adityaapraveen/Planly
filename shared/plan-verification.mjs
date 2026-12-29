import { editPlan } from './plan-edit.mjs'
import { planQualityReport } from './plan-quality.mjs'

const close = (a,b) => Math.abs(a-b) < 0.0005
const footprintMatches = (room, expected) =>
  Object.keys(expected).every(key => close(room[key],expected[key]))
const mm = value => Math.round(value * 1000) + ' mm'

function measure(intent, rooms) {
  const room = rooms.find(r => r.id === intent.id)
  const other = rooms.find(r => r.id === intent.other)
  if (!room || (intent.other && !other)) return { status:'Unverified', detail:'Room missing from the revision.' }
  const check = (ok, detail) => ({status:ok ? 'Fulfilled' : 'Missed', detail:room.name + ' · ' + detail})
  switch (intent.kind) {
    case 'depth':
      return check(close(room.height,intent.depth), 'depth target ' + mm(intent.depth) + ', measured ' + mm(room.height))
    case 'lock':
      return check(Boolean(room.locked) === intent.locked,
        (intent.locked ? 'lock' : 'unlock') + ' requested, now ' + (room.locked ? 'locked' : 'unlocked'))
    case 'convert':
      return check(room.name.split(' ')[0] === intent.label, 'requested use ' + intent.label)
    case 'swap':
      return check(room.floorId === other.floorId && footprintMatches(room,intent.first) && footprintMatches(other,intent.second),
        'exchange footprints with ' + other.name)
    case 'adjacent': {
      const gap = Math.min(Math.abs(room.y + room.height - other.y), Math.abs(other.y + other.height - room.y))
      const overlap = Math.min(room.x + room.width,other.x + other.width) - Math.max(room.x,other.x)
      return check(room.floorId === other.floorId && overlap > 0 && gap < 0.001, 'share a wall with ' + other.name)
    }
    case 'edge': {
      const column = rooms.filter(r => r.floorId === room.floorId && r.side === room.side).sort((a,b) => a.y-b.y)
      return check(room === column.at(intent.front ? 0 : -1), (intent.front ? 'front' : 'rear') + ' of column')
    }
    default:
      return {status:'Unverified',detail:'No measurable target.'}
  }
}

// Track cleared findings by room, even through intervening revisions. Remove a
// finding from the watch list when it returns so it is reported only once.
function recheck(parent, quality) {
  const before = planQualityReport(parent.plan)
  const cleared = [], reopened = []
  for (const room of quality.rooms) {
    const old = before.rooms.find(r => r.id === room.id)
    const watched = (parent.clearedFindings ?? []).filter(f => f.id === room.id).map(f => f.note)
    for (const note of new Set([...watched, ...(old?.warnings ?? [])])) {
      if (!room.warnings.includes(note)) cleared.push({id:room.id,note})
      else if (watched.includes(note)) reopened.push({name:room.name,note})
    }
  }
  return {cleared,reopened}
}

export function verifyRevision(parent, change, { edit, instruction, selection, intents }) {
  const {cleared,reopened} = recheck(parent,change.quality)
  let requested = intents
  let expected
  const outcomes = []
  const balance = /^balance rooms$/i.test(edit.trim())
  // A translated command can be executable but omit an explicit instruction.
  // Independently resolve supported original wording against the same parent.
  if (instruction.trim().toLowerCase() !== edit.trim().toLowerCase()) {
    try {
      const original = []
      expected = editPlan(parent.plan, instruction, selection, original).plan
      requested = original
    } catch {
      outcomes.push({status:'Unverified',detail:'Original wording needs review. Only the translated commands could be checked.'})
    }
  }
  if (balance) outcomes.push({status:'Unverified',detail:'Room balancing has no explicit target. Review the area changes.'})
  const targets = new Set()
  // Relative requests start from the saved drawing. A shared partition moved
  // by an earlier command must not silently lower the requested depth.
  const depths = new Map(parent.plan.rooms.map(room => [room.id, room.height]))
  for (const [index,intent] of requested.entries()) {
    targets.add(intent.id)
    if (intent.kind === 'swap') {
      targets.add(intent.other)
      depths.set(intent.id,intent.first.height)
      depths.set(intent.other,intent.second.height)
    }
    if (intent.kind === 'depth') {
      const depth = intent.absolute ? intent.amount : depths.get(intent.id) + intent.amount
      depths.set(intent.id,depth)
      if (requested.slice(index+1).some(i => i.kind === 'depth' && i.id === intent.id)) continue
      outcomes.push(measure({...intent,depth}, change.plan.rooms))
    } else outcomes.push(measure(intent, change.plan.rooms))
  }
  if (expected) {
    for (const room of expected.rooms) {
      const actual = change.plan.rooms.find(r => r.id === room.id)
      if (!actual || room.name !== actual.name || Boolean(room.locked) !== Boolean(actual.locked) ||
          room.floorId !== actual.floorId || ['x','y','width','height'].some(key => !close(room[key], actual[key]))) {
        outcomes.push({status:'Missed',detail:room.name + ' · translated result differs from the original command.'})
      }
    }
  }
  const indirect = balance ? [] : change.plan.rooms
    .filter(r => change.changes.includes(r.id) && !targets.has(r.id)).map(r => r.name)
  return {
    clearedFindings:cleared,
    verification:{outcomes, indirect, reopened, missed:outcomes.some(o => o.status === 'Missed')}
  }
}
