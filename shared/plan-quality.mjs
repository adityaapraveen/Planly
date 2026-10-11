// Product review targets, not jurisdictional requirements or compliance rules.
const targets = { Bedroom: [9, 25], Living: [12, 40], Lounge: [12, 40], Kitchen: [6, 20], Dining: [8, 25], Office: [6, 18], Bathroom: [2.5, 8], Utility: [2.5, 10] }
const rounded = value => Math.round(value * 100) / 100
export function planQualityReport(plan) {
  const rooms = plan.rooms.map(room => {
    const clearWidth = room.width - 0.15, clearDepth = room.height - 0.15
    const area = clearWidth * clearDepth
    const aspectRatio = Math.max(clearWidth, clearDepth) / Math.min(clearWidth, clearDepth)
    const target = Object.entries(targets).find(([name]) => room.name.startsWith(name))?.[1]
    const warnings = []
    if (target && area < target[0]) warnings.push(`Clear area is below the ${target[0]} m² concept target.`)
    if (target && area > target[1]) warnings.push(`Clear area exceeds the ${target[1]} m² review target; consider redistributing space.`)
    if (target && aspectRatio > 2.5) warnings.push('Long/narrow room: review furnishing and circulation.')
    if (room.name === 'Flexible space') warnings.push('Unassigned space requires a design decision.')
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
