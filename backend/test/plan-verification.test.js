import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFloorPlan, parsePlanPrompt } from '../../shared/floor-plan.mjs'
import { proposeRevision } from '../../shared/plan-conversation.mjs'
import { changeRule } from '../../shared/plan-checks.mjs'
import { revise } from '../src/services/plan-revision.service.js'

const base = { plan:buildFloorPlan(parsePlanPrompt('2 bedrooms 1 bathroom on a 12 x 15 m plot')) }
const verify = (edit,instruction) => proposeRevision(base,{edit,instruction}).verification

test('checks cumulative depth, absolute sizes, selection and indirect changes', () => {
  const report = verify('grow living by 30 cm, then make it another 10 cm deeper, lock it')
  assert.deepEqual(report.outcomes.map(o=>o.status),['Fulfilled','Fulfilled'])
  assert.match(report.outcomes[0].detail,/4167 mm/)
  assert.deepEqual(report.indirect,['Dining'])
  assert.equal(verify('set dining to 3.5 m').missed,false)
  assert.equal(verify('grow living by 1 ft').missed,false)
})

test('detects lost changes in the final geometry, in either command order', () => {
  for (const edit of ['grow dining by 10 cm, grow living by 30 cm','grow living by 30 cm, grow dining by 10 cm']) {
    const report = verify(edit)
    assert.equal(report.missed,true)
    assert.match(report.outcomes.find(o=>o.status==='Missed').detail,/Dining.*3467 mm.*3167 mm/)
  }
  assert.equal(verify('move living to rear, move dining to rear').missed,true)
  assert.equal(verify('lock living, unlock living, lock dining').missed,true)
})

test('checks both sides of swaps, room use and final adjacency', () => {
  assert.equal(verify('move kitchen next to dining').outcomes[0].status,'Fulfilled')
  assert.equal(verify('swap kitchen with dining').outcomes[0].status,'Fulfilled')
  assert.equal(verify('move kitchen next to dining, swap kitchen with living, lock dining').missed,true)
  const large = buildFloorPlan(parsePlanPrompt('2 floors 4 bedrooms 3 bathrooms study parking on an 18 x 24 m plot'))
  const report = proposeRevision({plan:large},{edit:'convert D10 to bathroom'}).verification
  assert.equal(report.outcomes[0].status,'Fulfilled')
})

test('checks explicit original instructions and labels unsupported free text', () => {
  assert.equal(verify('grow D01 by 20 cm','grow Living by 20 cm').missed,false)
  assert.equal(verify('grow D01 by 20 cm','grow Living by 30 cm').missed,true)
  assert.equal(verify('grow D01 by 20 cm','grow Living by 20 cm, lock it').missed,true)
  assert.equal(verify('grow D01 by 20 cm, lock it','grow Living by 20 cm').missed,true)
  const report = verify('grow D01 by 20 cm','Make this a nicer room for hosting friends')
  assert.deepEqual(report.outcomes.map(o=>o.status),['Unverified','Fulfilled'])
})

test('previously cleared findings reopen once on the correct revision branch', () => {
  const resolved = proposeRevision(base,{edit:'move kitchen next to dining'})
  const saved = changeRule(resolved,{kind:'min',value:10})
  const middle = proposeRevision(JSON.parse(JSON.stringify(saved)),{edit:'lock bedroom 1'})
  const edit = 'swap kitchen with living'
  const proposal = proposeRevision(middle,{edit})
  assert.deepEqual(revise(middle,{edit}).verification,proposal.verification)
  assert.equal(proposal.verification.reopened.length,1)
  assert.match(proposal.verification.reopened[0].note,/share a wall/)
  assert.deepEqual(proposeRevision(proposal,{edit:'unlock bedroom 1'}).verification.reopened,[])
  assert.equal(middle.clearedFindings.length,1)
  assert.deepEqual(verify('lock living').reopened,[])
})
