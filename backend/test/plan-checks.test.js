import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFloorPlan, parsePlanPrompt } from '../../shared/floor-plan.mjs'
import { changeRule, reviewChecks, parseCheck } from '../../shared/plan-checks.mjs'
import { proposeRevision } from '../../shared/plan-conversation.mjs'

const plan = buildFloorPlan(parsePlanPrompt('2 bedrooms 1 bathroom on a 12 x 15 m plot'))
const dining = plan.rooms.find(r => r.name === 'Dining')
const min = {kind:'min', roomId:dining.id, value:12}

test('a shared partition can break a neighbouring target without changing the original', () => {
  const saved = changeRule({plan}, min)
  const edit = proposeRevision(JSON.parse(JSON.stringify(saved)), {edit:'grow living by 30 cm'})
  const [check] = reviewChecks(edit.rules, plan, edit.plan)
  assert.equal(check.prior.status,'Pass')
  assert.equal(check.status,'Fail')
  assert.equal(check.gap,0.19)
  assert.equal(check.blocked,true)
  assert.equal(reviewChecks(saved.rules,plan)[0].actual,'13.03 m²')
  const smaller = proposeRevision(saved,{edit:'grow living by 10 cm'})
  assert.equal(reviewChecks(smaller.rules,plan,smaller.plan)[0].blocked,false)
})

test('targets can improve incrementally and cannot be made worse or silently dropped', () => {
  const saved = changeRule({plan}, {...min,value:16})
  const improved = proposeRevision(saved,{edit:'grow dining by 10 cm'})
  const [check] = reviewChecks(improved.rules,plan,improved.plan)
  assert.equal(check.status,'Fail')
  assert.equal(check.blocked,false)
  assert.equal(reviewChecks(improved.rules,improved.plan,plan)[0].blocked,true)
  const missing = {...plan,rooms:plan.rooms.filter(r => r !== dining)}
  assert.equal(reviewChecks(saved.rules,plan,missing)[0].status,'Unknown')
  const updated = changeRule(saved,min)
  assert.equal(updated.rules.length,1)
  assert.equal(changeRule(updated,{...min,remove:true}).rules.length,0)
  assert.equal(saved.rules[0].value,16)
})

test('total and position checks use all floors and stored geometry', () => {
  const large = buildFloorPlan(parsePlanPrompt('2 floors 4 bedrooms 3 bathrooms on an 18 x 24 m plot'))
  const total = changeRule({plan:large},{kind:'max',value:100})
  const [check] = reviewChecks(total.rules,large)
  assert.equal(check.actual,total.quality.totalRoomArea.toFixed(2)+' m²')
  assert.equal(check.status,'Fail')
  const fixed = changeRule({plan},{kind:'position',roomId:dining.id})
  const proposal = proposeRevision(fixed,{edit:'grow living by 10 cm'})
  assert.equal(reviewChecks(fixed.rules,plan,proposal.plan)[0].blocked,true)
})

test('parse explicit bounds and reject ambiguous or conflicting requirements', () => {
  assert.deepEqual(parseCheck('Keep Dining at least 12 m²',plan),min)
  assert.deepEqual(parseCheck('Keep it at least 12 sq m',plan,dining.id),min)
  assert.deepEqual(parseCheck('Keep total area at most 150 m2',plan),{kind:'max',value:150})
  assert.equal(parseCheck('grow living by 10 cm',plan),null)
  assert.throws(()=>parseCheck('Keep Bedroom at least 9 m²',plan))
  assert.throws(()=>parseCheck('Keep Dining at least 10 ft²',plan))
  const saved = changeRule({plan},min)
  assert.throws(()=>changeRule(saved,{...min,kind:'max',value:10}))
  for (const value of [0, -2, Infinity, 1.222]) assert.throws(()=>changeRule(saved,{...min,value}))
})
