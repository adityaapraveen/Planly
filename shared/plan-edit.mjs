import { drawPlan, minDepth } from './floor-plan.mjs'
import { planQualityReport, targets } from './plan-quality.mjs'

const round = n => Math.round(n * 10000) / 10000
const fixed = r => r.locked || r.name === 'Stairs'
const differs = (a,b) => Math.abs(a-b) > 0.001
const column = (plan, room) => plan.rooms.filter(r => r.floorId === room.floorId && r.side === room.side).sort((a,b) => a.y-b.y)
const geometry = ({ x, y, width, height, side }) => ({ x, y, width, height, side })

export function validateLayout(plan) {
  const errors = []
  const b = plan.building
  const west = plan.rooms.find(r => r.side === 0)?.width
  const east = b.width - 1.2 - west
  if (!(west >= 2.7 && east >= 2.7 - 0.0001)) errors.push('The room columns need at least 2.7 m each.')
  for (const floor of plan.floors) {
    for (const side of [0, 1]) {
      let end = b.y
      for (const r of column(plan, { floorId: floor.id, side })) {
        if (![r.x,r.y,r.width,r.height].every(Number.isFinite) ||
            differs(r.x, floor.offsetX + b.x + (side ? west + 1.2 : 0)) || differs(r.width, side ? east : west) ||
            differs(r.y, end)) errors.push('Check the boundaries around ' + r.name + ' on ' + floor.name + '.')
        if (r.height < minDepth(r.name) - 0.0001) errors.push(r.name + ' needs at least ' + minDepth(r.name) + ' m of depth.')
        end = r.y + r.height
      }
      if (differs(end, b.y + b.height)) errors.push('Room depths must fill ' + floor.name + ' without gaps.')
    }
  }
  const stairs = plan.rooms.filter(r => r.name === 'Stairs')
  if (plan.floors.length > 1 && (stairs.length !== plan.floors.length || stairs.some(r =>
    r.side !== stairs[0].side || differs(r.y, stairs[0].y) || differs(r.height, stairs[0].height)))) errors.push('Stair positions must align on every floor.')
  return errors
}

export function resolveRoom(plan, name, focus) {
  const key = name.trim().replace(/^the /,'').replace(/^(it|this room|selected room)$/, focus || '')
    .replace(/^(master|primary) bedroom$/, 'bedroom 1').replace(/^(living|dining) room$/, '$1').replace(/^study$/, 'office')
  const matches = plan.rooms.filter(r => r.name.toLowerCase() === key || r.id === key ||
    r.name.toLowerCase().startsWith(key + ' ') || plan.doors.some(d => d.roomId === r.id && d.id.toLowerCase() === key))
  if (matches.length > 1) throw Error('Which room do you mean? Replace “' + name + '” with ' +
    matches.map(r => r.name + ' (' + plan.doors.find(d => d.roomId === r.id)?.id + ')').join(' or ') + '.')
  if (matches.length !== 1) throw Error('Specify one room by name or door tag, e.g. Bedroom 1 or D02. Check “Edit examples” for supported phrases.')
  return matches[0]
}

function shiftDepth(plan, target, delta) {
  const list = column(plan, target)
  const index = list.indexOf(target)
  const candidates = []
  for (const direction of [1,-1]) {
    for (let i=index+direction; list[i] && !fixed(list[i]); i+=direction) candidates.push(list[i])
  }
  if (!candidates.length) throw Error('No unlocked neighbour can exchange space here.')
  const originalDepths = list.map(r => r.height)
  let remaining = delta
  for (const r of candidates) {
    const amount = Math.min(remaining, Math.max(0, r.height - minDepth(r.name)))
    r.height = round(r.height - amount)
    remaining = round(remaining - amount)
    if (!remaining) break
  }
  if (remaining > 0) throw Error('Only ' + round(delta - remaining) + ' m of additional depth is available in this column. Try a smaller change or unlock a neighbour.')
  target.height = round(target.height + delta)
  // Transfer only the cumulative depth change. Rebuilding a column from
  // rounded dimensions can displace an unrelated, fixed room by 0.1 mm.
  let offset = 0
  for (const [i, r] of list.entries()) {
    if (offset) r.y = round(r.y + offset)
    offset = round(offset + r.height - originalDepths[i])
  }
}

function command(plan, text, focus, intents) {
  const find = name => resolveRoom(plan, name, focus)
  const writable = r => {
    if (fixed(r)) throw Error(r.name + ' is fixed. Unlock rooms before changing them. Stairs stay aligned.')
    return r
  }
  let m
  if ((m = text.match(/^(lock|unlock) (.+)$/))) {
    const r = find(m[2])
    if (r.name === 'Stairs') throw Error('Stairs stay fixed across all floors.')
    intents?.push({kind:'lock', id:r.id, locked:m[1] === 'lock'})
    r.locked = m[1] === 'lock'
    return r.id
  }
  if ((m = text.match(/^swap (.+?) (?:with|and) (.+)$/))) {
    const a = writable(find(m[1])), b = writable(find(m[2]))
    if (a.floorId !== b.floorId) throw Error('Swap rooms on the same floor.')
    intents?.push({kind:'swap', id:a.id, other:b.id, first:geometry(b), second:geometry(a)})
    const old = geometry(a)
    Object.assign(a, geometry(b))
    Object.assign(b, old)
    return a.id
  }
  if ((m = text.match(/^move (.+?) (?:to (?:the )?(front|back|rear)|next to (.+))$/))) {
    const r = writable(find(m[1]))
    const anchor = m[3] && find(m[3])
    if (anchor && (anchor.floorId !== r.floorId || anchor.id === r.id)) throw Error('Pick two different rooms on the same floor.')
    intents?.push(anchor ? {kind:'adjacent', id:r.id, other:anchor.id}
      : {kind:'edge', id:r.id, front:m[2] === 'front'})
    const dest = column(plan, anchor || r)
    if (anchor && anchor.side !== r.side) {
      const candidates = dest.filter(other => !fixed(other) && Math.abs(dest.indexOf(other)-dest.indexOf(anchor)) === 1 && other.height >= minDepth(r.name) && r.height >= minDepth(other.name))
      if (!candidates.length) throw Error('No unlocked room next to ' + anchor.name + ' can exchange places.')
      return command(plan, 'swap ' + r.id + ' with ' + candidates[0].id, focus)
    }
    dest.splice(dest.indexOf(r),1)
    dest.splice(anchor ? dest.indexOf(anchor)+1 : m[2] === 'front' ? 0 : dest.length, 0, r)
    let y = plan.building.y
    for (const item of dest) { item.y = round(y); y += item.height }
    return r.id
  }
  if ((m = text.match(/^(?:convert|turn|change) (.+?) (?:into|to) (?:an? )?(office|study|utility|bedroom|bathroom)$/))) {
    const r = writable(find(m[1]))
    if (!['Flexible space','Storage'].includes(r.name)) throw Error('Convert a Flexible space or Storage zone using its door tag.')
    const type = m[2] === 'study' ? 'office' : m[2]
    const label = type[0].toUpperCase() + type.slice(1)
    intents?.push({kind:'convert', id:r.id, label})
    if (['bedroom','bathroom'].includes(type)) {
      const key = type + 's'
      if (++plan.requirements[key] > (type === 'bedroom' ? 6 : 4)) throw Error('Room count exceeds the supported range.')
      r.name = label + ' ' + plan.requirements[key]
    } else {
      if (plan.requirements[type]) throw Error('This plan already includes ' + type + ' space.')
      plan.requirements[type] = true
      r.name = label
    }
    return r.id
  }
  const resize = text
    .replace(/^make it another (.+) (larger|bigger|deeper|smaller|shorter)$/, 'make it $2 by $1')
    .replace(/^make (.+?) (larger|bigger|deeper|smaller|shorter)(.*)$/, (_,room,action,amount) =>
    (/smaller|shorter/.test(action) ? 'shrink ' : 'grow ') + room + amount)
  if ((m = resize.match(/^(grow|enlarge|expand|shrink|reduce|set) (.+?)(?: (?:by |to )?(\d*\.?\d+)\s*(m|cm|mm|ft|metres?|meters?|feet)(?: deep)?)?$/))) {
    const r = writable(find(m[2]))
    if (m[1] === 'set' && !m[3]) throw Error('Specify gross depth, e.g. Set Living to 4 m.')
    const amount = m[3] ? Number(m[3]) * ({cm:0.01, mm:0.001, ft:0.3048, feet:0.3048}[m[4]] || 1) : 0.3
    if (!(amount >= 0.001 && amount <= 60)) throw Error('Enter a distance from 1 mm to 60 m.')
    const delta = m[1] === 'set' ? amount-r.height : /shrink|reduce/.test(m[1]) ? -amount : amount
    intents?.push({kind:'depth', id:r.id, absolute:m[1] === 'set', amount:round(m[1] === 'set' ? amount : delta)})
    shiftDepth(plan,r,round(delta))
    return r.id
  }
  throw Error('Try “Grow Living by 30 cm”, “Lock Bedroom 1” or “Swap Kitchen with Dining”. No changes applied.')
}

function finish(original, draft) {
  const error = validateLayout(draft)[0]
  if (error) throw Error(error)
  const changes = []
  for (const r of draft.rooms) {
    const old = original.rooms.find(o => o.id === r.id)
    r.area = round((r.width-0.15)*(r.height-0.15))
    const moved = Object.keys(geometry(r)).some(k => differs(r[k], old[k])) || old.name !== r.name
    if (moved && (old.name === 'Stairs' || (old.locked && r.locked))) throw Error(old.name + ' must stay in place.')
    if (moved || !!old.locked !== !!r.locked) changes.push(r.id)
  }
  if (!changes.length) throw Error('The plan already matches this request.')
  const plan = drawPlan({ ...draft, version: 'studio-revision-v1',
    checks: ['Column coverage and room depths checked', 'Corridor openings regenerated', ...(draft.floors.length > 1 ? ['Stair positions aligned'] : [])] })
  const quality = planQualityReport(plan)
  if (original.version === 'ai-corridor-layout-v1' || original.enforceAiLimits) {
    plan.enforceAiLimits = true
    for (const r of plan.rooms.filter(r => /^(Bedroom|Living|Lounge|Office|Dining)/.test(r.name))) {
      const [min] = targets[r.name.split(' ')[0]]
      const ratio = (r.width - .15)/(r.height - .15)
      if (r.area < min-.001 || ratio > 3 || ratio < 1/3) throw Error(r.name + ' would violate AI layout targets. Try a smaller edit.')
    }
  }
  return { plan, quality, changes }
}

export function editPlan(plan, instruction, focus, intents) {
  const draft = structuredClone(plan)
  const parts = instruction.trim().toLowerCase().replace(/[.!]$/, '').split(/\s*(?:[,;]|\bthen\b)\s*/).filter(Boolean)
  if (!parts.length || parts.length > 6) throw Error('Enter one to six edits, separated by commas.')
  for (const part of parts) focus = command(draft,part.replace(/^(?:and |please )+/,''),focus,intents)
  return { ...finish(plan,draft), focus }
}

// Local search moves one shared partition at a time. Score the two affected
// rooms by area shortfall, surplus and aspect ratio. Never cross fixed rooms.
function penalty(r, depth) {
  const range = targets[r.name.split(' ')[0]]
  if (!range) return 0
  const w = r.width-.15, d = depth-.15, area = w*d
  return 4*Math.max(0,range[0]-area)**2 + Math.max(0,area-range[1])**2 + 3*Math.max(0, w/d-2.5,d/w-2.5)**2
}

export function balancePlan(plan, floorId = 'all') {
  const draft = structuredClone(plan)
  for (const floor of draft.floors.filter(f => floorId === 'all' || f.id === floorId)) {
    for (const side of [0,1]) {
      const list = column(draft, {floorId:floor.id,side})
      for (let pass=0; pass<10; pass++) {
        let changed = false
        for (let i=1; i<list.length; i++) {
          const a = list[i-1], b = list[i]
          if (fixed(a) || fixed(b)) continue
          let best = 0, score = penalty(a,a.height)+penalty(b,b.height)
          const min = Math.ceil((minDepth(a.name)-a.height)*100)
          const max = Math.floor((b.height-minDepth(b.name))*100)
          for (let cm=min; cm<=max; cm++) {
            const delta = cm/100
            const cost = penalty(a,a.height+delta)+penalty(b,b.height-delta)
            if (cost < score-0.00001) { best = delta; score = cost }
          }
          if (!best) continue
          a.height = round(a.height+best)
          b.y = round(b.y+best)
          b.height = round(b.height-best)
          changed = true
        }
        if (!changed) break
      }
    }
  }
  const before = planQualityReport(plan)
  const result = finish(plan,draft)
  if (result.quality.warningCount > before.warningCount) throw Error('Rebalancing would add review notes. Try a room swap or a different brief.')
  return result
}
