// Keep each revision self-contained for recent decisions. The oldest entry's
// parent points to the previous page on this branch, including offline plans.
const pageSize = 20

export function evidenceLink(value) {
  if (!value || typeof value !== 'string' || value.length > 1000) return null
  try {
    const link = new URL(value)
    return link.protocol === 'https:' && !link.username && !link.password ? link.href : null
  } catch {
    return null
  }
}

export function decisionPage(result) {
  const entries = result.decisions ?? []
  return { entries, older: result.hasEarlierDecisions ? entries.at(-1)?.parentId : null }
}

export function decisionsForRoom(entries, roomId) {
  return entries.filter(entry => !roomId || entry.allRooms || entry.rooms.some(room => room.id === roomId))
}

export function recordDecision(parent, revision, { id, parentId, approvedAt, actor, note, rule }) {
  const prior = parent.decisions ?? []
  const allRooms = Boolean(rule && !rule.roomId)
  const ids = rule ? [rule.roomId] : revision.changes
  const rooms = revision.plan.rooms.filter(room => ids.includes(room.id)).map(room => {
    const before = parent.plan.rooms.find(r => r.id === room.id)
    return { id:room.id, name:room.name, floorId:room.floorId, before:before.area, after:room.area }
  })
  const entry = {
    revisionId:id, parentId, approvedAt, actor, decision:revision.edit,
    rationale:note?.rationale?.trim() || null, evidence:evidenceLink(note?.evidence),
    allRooms, rooms
  }
  return {
    ...revision, parentId, decisions:[entry,...prior.slice(0,pageSize - 1)],
    hasEarlierDecisions:Boolean(parent.hasEarlierDecisions || prior.length >= pageSize)
  }
}

// Design rationale, approver identity and supporting links stay out of CAD handoffs.
export function conceptExport(result, prompt) {
  const output = { ...result, prompt }
  delete output.conversation
  delete output.decisions
  delete output.hasEarlierDecisions
  return output
}
