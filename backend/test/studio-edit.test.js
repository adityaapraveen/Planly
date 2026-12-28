import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFloorPlan, parsePlanPrompt, floorPlanDxf } from '../../shared/floor-plan.mjs'
import { editPlan, balancePlan, validateLayout } from '../../shared/plan-edit.mjs'
import { blocksSwing, planQualityReport } from '../../shared/plan-quality.mjs'

const plan = buildFloorPlan(parsePlanPrompt('2 bedrooms 1 bathroom on a 12 x 15 m plot'))
test('edits preserve the original, redraw CAD and remember the focused room', () => {
  const original = structuredClone(plan)
  const edited = editPlan(plan,'Grow Living by 30 cm, then make it bigger by 0.1 m')
  assert.equal(edited.plan.rooms[0].height,4.1667)
  assert.deepEqual(edited.changes,plan.rooms.slice(0,2).map(r=>r.id))
  assert.deepEqual(validateLayout(edited.plan),[])
  assert.notEqual(floorPlanDxf(plan),floorPlanDxf(edited.plan))
  assert.deepEqual(plan,original)
})

test('rejects partial, ambiguous, infeasible and locked changes', () => {
  const locked = editPlan(plan,'lock Dining').plan
  for (const text of ['grow living by 2 m','swap dining with kitchen','grow bedroom','lock kitchen, fly away','shrink bedroom 1 by 4 m']) {
    assert.throws(()=>editPlan(locked,text))
  }
  assert.equal(locked.rooms.filter(r=>r.locked).length,1)
  assert.throws(()=>editPlan(plan,'swap bathroom 1 with living'), /depth/)
})

test('check actual swing quadrant and reduce warnings without moving stairs', () => {
  const r = { x:0,y:0,width:4,height:3,side:1 }
  const box = { x:0.2,y:1.1,width:0.2,depth:0.2 }
  assert.ok(blocksSwing(r,box))
  assert.ok(!blocksSwing(r,{...box,y:0.5}))
  assert.ok(!blocksSwing(r,{...box,x:0.8,y:1.85}))
  const big = buildFloorPlan(parsePlanPrompt('2 floors 4 bedrooms 3 bathrooms study parking on an 18 x 24 m plot'))
  const balanced = balancePlan(big)
  assert.deepEqual(validateLayout(balanced.plan),[])
  assert.ok(balanced.quality.warningCount < planQualityReport(big).warningCount)
  const changed = editPlan(big,'Convert D10 to a bathroom').plan
  assert.equal(changed.doors.find(d=>d.id==='D10').room,'Bathroom 4')
  assert.equal(changed.requirements.bathrooms,4)
  assert.equal(big.requirements.bathrooms,3)
})

import { interpretEdit, revise } from '../src/services/plan-revision.service.js'

test('AI instructions are validated before preview and replayed from the original',async()=>{
  const request={edit:'Please expand the living room slightly'}
  const edit=await interpretEdit({plan},request,async()=>JSON.stringify({edit:'grow D01 by 20 cm'}))
  assert.equal(revise({plan},{edit}).plan.rooms[0].height,3.9667)
  await assert.rejects(interpretEdit({plan},request,async()=>'{"edit":"destroy the plan"}'))
  await assert.rejects(interpretEdit({plan},request,async()=>'{"edit":null}'))
})
