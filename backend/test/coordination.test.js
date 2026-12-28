import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFloorPlan, parsePlanPrompt, floorPlanDxf, floorPlanScheduleCsv } from '../../shared/floor-plan.mjs'
import { editPlan } from '../../shared/plan-edit.mjs'
import { compareReference, readReference } from '../../shared/coordination.mjs'

const plan = buildFloorPlan(parsePlanPrompt('2 bedrooms on 12 x 15 m'))
const compare = (name,body) => compareReference(plan,readReference(name,body))
test('checks independent tag evidence in R12/R2000 drawings and schedule rows',()=>{
  for(const version of ['R12','R2000']) {
    const dxf = floorPlanDxf(plan,{version})
    assert.equal(compare('sheet.dxf',dxf).matched,plan.doors.length)
    assert.deepEqual(compare('sheet.dxf',dxf.replace('\nD01\n','\nD99\n')).findings.map(f=>f.id),['D01','D99'])
  }
  const csv = floorPlanScheduleCsv(plan)
  assert.equal(compare('doors.csv',csv.replace('(m)','(mm)').replaceAll('"0.9"','"900"')).findings.length,0)
  const changed = csv.replace('D02','D01').replace('"Kitchen"','"Kitchen, north"').replace('"0.9"','"0.8"')
  assert.deepEqual(compare('doors.csv',changed).findings.map(f=>f.issue),['Opening width','Duplicate tag','Missing from reference','Room'])
  assert.throws(()=>compare('bad.csv',csv.replace('"0.9"','""')))
  assert.throws(()=>compare('bad.dxf','not a drawing'))
})

test('reports geometric changes in an independent plan export even when tags agree',()=>{
  const revision = editPlan(plan,'grow living by 20 cm')
  const report = compare('revision.json',JSON.stringify(revision))
  assert.ok(report.findings.some(f=>f.issue==='Zone depth' && f.id==='D01'))
  assert.equal(report.matched,plan.doors.length-2)
})
