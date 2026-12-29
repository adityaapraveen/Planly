import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFloorPlan, parsePlanPrompt } from '../../shared/floor-plan.mjs'
import { changeRule, reviewChecks } from '../../shared/plan-checks.mjs'
import { proposeRevision } from '../../shared/plan-conversation.mjs'
import { designImpact, smallerResize } from '../../shared/plan-impact.mjs'
import { revise } from '../src/services/plan-revision.service.js'

const plan = buildFloorPlan(parsePlanPrompt('2 bedrooms 1 bathroom on a 12 x 15 m plot'))
const dining = plan.rooms[1].id
const saved = changeRule({ plan }, { kind:'min', roomId:dining, value:12 })
const edit = 'grow living by 30 cm'

test('transfers depth between neighbours without shifting a third fixed room by rounding', () => {
  const result = changeRule(saved, {kind:'position',roomId:plan.rooms[2].id})
  const proposal = proposeRevision(result, { edit })
  const impact = designImpact(plan, proposal.plan)
  assert.deepEqual(impact.rooms.map(r=>[r.name,r.depthChange]), [['Living',300],['Dining',-300]])
  assert.equal(impact.rooms[1].to,11.81)
  assert.equal(proposal.plan.rooms[2].y, plan.rooms[2].y)
  assert.equal(reviewChecks(result.rules,plan,proposal.plan)[1].status,'Pass')
})

test('a smaller change validates all checks and replays through the API service', () => {
  const original = structuredClone(saved)
  const proposal = proposeRevision(saved,{edit})
  const option = smallerResize(saved,proposal)
  assert.equal(option.edit,'Grow D01 by 25 cm')
  assert.deepEqual(revise(saved,option).plan,option.plan)
  assert.equal(reviewChecks(saved.rules,plan,option.plan)[0].actual,'12.02 m²')
  assert.ok(reviewChecks(saved.rules,plan,proposeRevision(saved,{edit:'grow living by 26 cm'}).plan)[0].blocked)
  assert.deepEqual(saved,original)
  assert.equal(option.conversation.length,1)
  assert.equal(option.conversation[0].instruction,option.edit)
})

test('supports shrink, respects multiple checks, and never drops compound instructions', () => {
  const limited = changeRule(saved,{kind:'max',roomId:dining,value:13.5})
  const shrink = proposeRevision(limited,{edit:'make it smaller by 0.3 m',selection:plan.rooms[0].id})
  assert.equal(smallerResize(limited,shrink).edit,'Shrink D01 by 11 cm')
  const fixed = changeRule(limited,{kind:'position',roomId:dining})
  assert.equal(smallerResize(fixed,proposeRevision(fixed,{edit})),null)
  assert.equal(smallerResize(saved,proposeRevision(saved,{edit:edit+', lock it'})),null)
  assert.equal(smallerResize(saved,proposeRevision(saved,{edit:'lock living'})),null)
})

test('reports resolved and new notes even when geometry stays the same', () => {
  const changed = structuredClone(plan)
  changed.doors = changed.doors.filter(d=>d.roomId!==dining)
  const added = designImpact(plan,changed).rooms[0]
  assert.equal(added.id,dining)
  assert.equal(added.delta,0)
  assert.match(added.added[0],/corridor door/)
  assert.deepEqual(designImpact(changed,plan).rooms[0].resolved,added.added)
})
