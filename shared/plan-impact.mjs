import { planQualityReport } from './plan-quality.mjs'
import { reviewChecks } from './plan-checks.mjs'
import { proposeRevision } from './plan-conversation.mjs'

// Compare stable room IDs across all floors, including neighbours whose only
// change is a new or resolved review note.
export function designImpact(original, proposed) {
  const before = planQualityReport(original)
  const after = planQualityReport(proposed)
  const rooms = []
  for (const room of proposed.rooms) {
    const old = original.rooms.find(r => r.id === room.id)
    const prior = before.rooms.find(r => r.id === room.id)
    const current = after.rooms.find(r => r.id === room.id)
    const added = current.warnings.filter(note => !prior.warnings.includes(note))
    const resolved = prior.warnings.filter(note => !current.warnings.includes(note))
    const moved = room.x !== old.x || room.y !== old.y || room.floorId !== old.floorId
    const resized = room.width !== old.width || room.height !== old.height
    const lockChanged = !!room.locked !== !!old.locked
    if (!moved && !resized && !lockChanged && old.name === room.name && !added.length && !resolved.length) continue
    rooms.push({
      id: room.id, name: room.name, priorName: old.name,
      floorId: room.floorId, floor: proposed.floors.find(f => f.id === room.floorId).name,
      from: prior.area, to: current.area, delta: Math.round((current.area - prior.area) * 100) / 100,
      depthChange: Math.round((room.height - old.height) * 1000),
      moved, resized, lock: lockChanged ? (room.locked ? 'Locked' : 'Unlocked') : null,
      added, resolved
    })
  }
  return { rooms, before: before.warningCount, after: after.warningCount }
}

// Only resize a single requested room. Never drop parts of a compound instruction.
// Search whole centimetres in the requested direction. Revalidate each candidate
// because a smaller partition shift can still affect other rooms or fixed geometry.
export function smallerResize(result, proposal) {
  if (/[,;]|\bthen\b/i.test(proposal.edit) ||
      !/^(?:please )?(?:grow|enlarge|expand|shrink|reduce|set|make) /i.test(proposal.edit.trim())) return null
  const target = result.plan.rooms.find(r => r.id === proposal.focus)
  const next = proposal.plan.rooms.find(r => r.id === proposal.focus)
  if (!target || !next) return null
  const delta = next.height - target.height
  const verb = delta > 0 ? 'Grow' : 'Shrink'
  const tag = result.plan.doors.find(d => d.roomId === target.id)?.id ?? target.id
  let low = 1, high = Math.ceil(Math.abs(delta) * 100 - 1e-7) - 1
  let best = null
  while (low <= high) {
    const cm = Math.floor((low + high) / 2)
    const edit = verb + ' ' + tag + ' by ' + cm + ' cm'
    let candidate
    try {
      candidate = proposeRevision(result, { edit, selection: proposal.selection, scope: proposal.scope })
    } catch {
      high = cm - 1
      continue
    }
    const checks = reviewChecks(result.rules, result.plan, candidate.plan)
    if (candidate.focus !== target.id || checks.some(check => check.blocked)) {
      high = cm - 1
    } else {
      best = { ...candidate, selection: proposal.selection, scope: proposal.scope }
      low = cm + 1
    }
  }
  return best
}
