import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFloorPlan, parsePlanPrompt, validateAIPlacement } from '../../shared/floor-plan.mjs'
import { planQualityReport, roomScheduleCsv } from '../../shared/plan-quality.mjs'

test('quality report recomputes clear areas and flags unresolved/oversized rooms', () => {
  const plan = buildFloorPlan(parsePlanPrompt('A 2 floor house with 4 bedrooms, 3 bathrooms and parking on an 18 x 24 m plot'))
  plan.rooms[0].area = 99999
  const report = planQualityReport(plan)
  assert.notEqual(report.rooms[0].area, 99999)
  assert.ok(report.rooms.find(room => room.name === 'Flexible space').warnings.length)
  assert.ok(report.warningCount > 0)
  assert.ok(report.limitations.some(note => /not local code/.test(note)))
  assert.match(roomScheduleCsv(plan), /Clear area/)
})

test('AI validator rejects plausible gross dimensions with undersized clear area', () => {
  const plan = buildFloorPlan(parsePlanPrompt('A 2 bedroom house with 1 bathroom on a 30 x 40 ft plot'))
  const placement = { leftWidth: plan.rooms[0].width, rooms: plan.rooms.map(({ id, side, y, height }) => ({ id, side, y, height })) }
  assert.ok(validateAIPlacement(plan, placement).some(error => /clear area/.test(error)))
})
