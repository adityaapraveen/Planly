import { resolveRoom } from './plan-edit.mjs'
import { planQualityReport } from './plan-quality.mjs'

const round = n => Math.round(n * 100) / 100
const footprint = ({ floorId, x, y, width, height }) => ({ floorId, x, y, width, height })
const sameRule = (a,b) => a.kind === b.kind && a.roomId === b.roomId

export function ruleLabel(rule) {
  return rule.kind === 'position' ? rule.name + ' · fixed footprint'
    : rule.name + (rule.kind === 'min' ? ' ≥ ' : ' ≤ ') + rule.value.toFixed(2) + ' m²'
}

// The API receives only intent. Capture names and coordinates from the owned revision.
export function changeRule(result, action) {
  const { plan, rules = [] } = result
  const { kind, roomId, value, remove } = action
  const previous = rules.find(r => sameRule(r, action))
  const room = plan.rooms.find(r => r.id === roomId)
  const next = rules.filter(r => !sameRule(r, action))
  let rule = previous
  if (remove) {
    if (!previous) throw Error('That check no longer exists.')
  } else {
    if (roomId !== undefined && !room) throw Error('Select a room in this plan.')
    if (kind === 'position') {
      if (!room || previous || value !== undefined) throw Error('Choose a room without a fixed footprint.')
      rule = { kind, roomId, name: room.name, baseline: footprint(room) }
    } else {
      if (!['min','max'].includes(kind) || !Number.isFinite(value) || value <= 0 || value > 100000 || round(value) !== value)
        throw Error('Enter a positive area up to 100000 m² with at most two decimals.')
      if (previous?.value === value) throw Error('This check is already saved.')
      const other = next.find(r => r.roomId === roomId && r.kind === (kind === 'min' ? 'max' : 'min'))
      if (other && (kind === 'min' ? value > other.value : value < other.value))
        throw Error('The minimum cannot exceed the maximum.')
      rule = { kind, ...(room && { roomId }), name: room?.name ?? 'All rooms', value }
    }
    next.push(rule)
  }
  return {
    clearedFindings: result.clearedFindings ?? [],
    plan, rules: next, quality: planQualityReport(plan), changes: [],
    focus: room?.id ?? null, conversation: result.conversation ?? [],
    edit: (remove ? 'Remove ' : previous ? 'Update ' : 'Add ') + ruleLabel(rule),
    mode: 'Edited concept'
  }
}

function measure(rule, plan, quality) {
  const room = plan.rooms.find(r => r.id === rule.roomId)
  const unknown = { status: 'Unknown', actual: 'Unavailable', gap: null }
  if (rule.roomId && (!room || room.name !== rule.name)) return unknown
  if (rule.kind === 'position') {
    const current = footprint(room)
    if (!current.floorId || ![room.x,room.y,room.width,room.height].every(Number.isFinite)) return unknown
    const moved = Object.keys(current).some(key => current[key] !== rule.baseline[key])
    return { status: moved ? 'Fail' : 'Pass', actual: moved ? 'Footprint changed' : 'Unchanged', gap: Number(moved) }
  }
  const area = room ? quality.rooms.find(r => r.id === room.id)?.area : quality.totalRoomArea
  if (!Number.isFinite(area) || !plan.rooms.length) return unknown
  const gap = Math.max(0, round(rule.kind === 'min' ? rule.value - area : area - rule.value))
  return { status: gap ? 'Fail' : 'Pass', actual: area.toFixed(2) + ' m²', gap }
}

export function reviewChecks(rules = [], original, proposal = original) {
  if (!rules.length) return []
  const before = planQualityReport(original)
  const after = original === proposal ? before : planQualityReport(proposal)
  return rules.map(rule => {
    const prior = measure(rule, original, before)
    const current = measure(rule, proposal, after)
    const blocked = current.gap === null || current.gap > (prior.gap ?? 0)
    return { rule, prior, ...current, blocked }
  })
}

// Parse explicit targets locally so an area request cannot become a depth edit.
export function parseCheck(input, plan, selection) {
  const text = input.trim().toLowerCase().replace(/[.!]$/, '')
  const match = text.match(/^(?:keep |set )?(.+?) (?:to )?at (least|most) (\d+(?:\.\d+)?)\s*(?:m²|m2|sq\.?\s*m|square met(?:er|re)s?)$/)
  if (match) {
    const [, name, bound, amount] = match
    const room = /^(?:all rooms|total area|total room area)$/.test(name) ? null : resolveRoom(plan, name, selection)
    return { kind: bound === 'least' ? 'min' : 'max', ...(room && {roomId:room.id}), value:Number(amount) }
  }
  if (/\bat (least|most)\b|\d\s*(?:m²|m2|sq\b|square )/.test(text))
    throw Error('Set one area check at a time, for example “Keep Dining at least 12 m²”.')
  return null
}
