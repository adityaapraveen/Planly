import test from 'node:test'
import assert from 'node:assert/strict'
import {assessSite,project} from '../../shared/site-check.mjs'

const points=[[0,0],[1,0],[1,1],[0,1],[.2,.3],[.75,.8],[.5,.5]]
const data={width:1000,height:600,threshold:10}
function evaluate(points,errors={}) {
  return assessSite({...data,pairs:points.map((drawing,i)=>({
    drawing,photo:[drawing[0]+(errors[i]||0),drawing[1]]
  }))})
}
test('rectifies a perspective view using only the four controls',()=>{
  const h=[.8,.03,.05,.02,.85,.03,.2,.1]
  const result=assessSite({...data,pairs:points.map(drawing=>({drawing,photo:project(h,drawing)}))})
  assert.ok(result.residual<1e-8)
  assert.ok(result.findings[0].offset<1e-8)
  assert.equal(result.findings[0].status,'Below review threshold')
})
test('withholds deviations when independent check errors are too large or straddle the threshold',()=>{
  for(const [error,status] of [[.002,'Possible deviation'],[.008,'Field verification required'],[.02,'Field verification required']]){
    const result=evaluate(points,{4:error,6:.015})
    assert.equal(result.findings[0].status,status)
    assert.ok(Math.abs(result.residual-error*1000)<1e-8)
  }
})
test('rejects collapsed or crossed corners, extrapolation and reused checkpoints',()=>{
  for(const [i,p] of [[1,[0,0]],[2,[.1,.1]],[6,[2,.5]],[6,points[4]],[5,points[4]],[4,points[0]]])
    assert.throws(()=>evaluate(points.with(i,p)))
  assert.equal(evaluate(points.slice(0,4)).uncertain,true)
})
