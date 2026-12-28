// Product review targets, not jurisdictional requirements or compliance rules.
export const targets = { Bedroom: [9, 25], Living: [12, 40], Lounge: [12, 40], Kitchen: [6, 20], Dining: [8, 25], Office: [6, 18], Bathroom: [2.5, 8], Utility: [2.5, 10] }
const rounded = value => Math.round(value * 100) / 100
// Test the actual quarter circle swept by the leaf, in hinge-local coordinates.
export function blocksSwing(room, box) {
  const dx = room.side ? box.x - room.x : room.x + room.width - box.x - box.width
  const dy = box.y - (room.y + room.height / 2 - 0.45)
  return dx + box.width > 0 && dy + box.depth > 0 && Math.hypot(Math.max(0, dx), Math.max(0, dy)) < 0.899
}

export function planQualityReport(plan) {
  const rooms = plan.rooms.map(room => {
    const clearWidth = room.width - 0.15, clearDepth = room.height - 0.15
    const area = clearWidth * clearDepth
    const aspectRatio = Math.max(clearWidth, clearDepth) / Math.min(clearWidth, clearDepth)
    const target = targets[room.name.split(' ')[0]]
    const warnings = []
    if (target && area < target[0]) warnings.push(`Clear area is below the ${target[0]} m² concept target.`)
    if (target && area > target[1]) warnings.push(`Clear area exceeds the ${target[1]} m² review target; consider redistributing space.`)
    if (target && aspectRatio > 2.5) warnings.push('Long/narrow room: review furnishing and circulation.')
    if (room.name === 'Flexible space') warnings.push('Unassigned space requires a design decision.')
    const furniture = plan.furniture?.filter(item => item.roomId === room.id) || []
    if (furniture.some(item => blocksSwing(room, item))) warnings.push('Furniture intersects the door swing. Move the fixture or change room dimensions.')
    if (furniture.some(item => item.x < room.x + 0.074 || item.y < room.y + 0.074 ||
        item.x + item.width > room.x + room.width - 0.074 || item.y + item.depth > room.y + room.height - 0.074))
      warnings.push('A fixture crosses the inner wall face.')
    if (!plan.doors?.some(door => door.roomId === room.id && door.floorId === room.floorId)) warnings.push('No corridor door is scheduled for this room.')
    if (room.name === 'Kitchen' && !plan.rooms.some(other => other.floorId === room.floorId && other.name === 'Dining' &&
        other.side === room.side && Math.abs(Math.abs(other.y + other.height/2 - room.y - room.height/2) - (room.height + other.height)/2) < 0.001))
      warnings.push('Kitchen and dining do not share a wall. Consider moving them together.')
    if (/^Bathroom/.test(room.name) && plan.floors.length > 1) {
      const index = plan.floors.findIndex(floor => floor.id === room.floorId)
      if (index > 0 && !plan.rooms.some(other => other.floorId === plan.floors[index - 1].id && other.side === room.side &&
          /^(Bathroom|Kitchen|Utility)/.test(other.name) && Math.min(room.y + room.height, other.y + other.height) > Math.max(room.y, other.y)))
        warnings.push('No wet room overlaps below. Review the plumbing route.')
    }
    return { id: room.id, floorId: room.floorId, name: room.name, clearWidth: rounded(clearWidth), clearDepth: rounded(clearDepth), area: rounded(area), aspectRatio: rounded(aspectRatio), warnings }
  })
  return {
    version: 'concept-quality-v1', roomCount: rooms.length,
    totalRoomArea: rounded(rooms.reduce((sum, room) => sum + room.area, 0)),
    warningCount: rooms.reduce((sum, room) => sum + room.warnings.length, 0), rooms,
    limitations: ['Area targets are product defaults, not local code.', 'Room area excludes schematic wall faces; total excludes corridor and site.', 'Stair rise/run, structural safety, accessibility, furniture clearance, daylight and jurisdictional compliance require professional review.']
  }
}
export function roomScheduleCsv(plan) {
  const quote = value => `"${String(value).replaceAll('"', '""')}"`
  return ['Floor,Room,Clear width (m),Clear depth (m),Clear area (m2),Aspect ratio,Review notes', ...planQualityReport(plan).rooms.map(room => [room.floorId, room.name, room.clearWidth, room.clearDepth, room.area, room.aspectRatio, room.warnings.join(' ')].map(quote).join(','))].join('\r\n') + '\r\n'
}
