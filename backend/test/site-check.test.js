import test from 'node:test'
import assert from 'node:assert/strict'
import {assessSite,project,drawingScale} from '../../shared/site-check.mjs'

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

test('scaled comparisons preserve physical estimates across raster sizes and perspective',()=>{
  const h=[.8,.03,.05,.02,.85,.03,.2,.1]
  const pairs=points.map((drawing,i)=>({drawing,photo:project(h,i===6?[.525,.5]:drawing)}))
  for (const resolution of [0.5,1,2,3]) {
    const result=assessSite({pairs,width:1000*resolution,height:600*resolution,threshold:50,
      calibration:{a12:5000,a14:3000}})
    assert.equal(result.unit,'mm')
    assert.ok(Math.abs(result.findings[0].offset-125)<1e-6)
    assert.equal(result.findings[0].status,'Possible deviation')
  }
})

test('withholds fine measurements and rejects inconsistent, short or parallel references',()=>{
  const pairs=points.map(drawing=>({drawing,photo:drawing}))
  const input={...data,pairs,calibration:{a12:5000,a14:3000}}
  assert.equal(assessSite({...input,threshold:5}).findings[0].status,'Field verification required')
  assert.throws(()=>assessSite({...input,calibration:{a12:5000,a14:30500}}),/Scales differ/)
  assert.throws(()=>assessSite({...input,height:90}),/100 pixels/)
  assert.throws(()=>drawingScale(pairs.with(3,{drawing:[.75,.45]}),1000,600,input.calibration),/30°/)
  assert.equal(assessSite({...input,calibration:undefined}).unit,'px')
})
