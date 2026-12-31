import test from 'node:test'
import assert from 'node:assert/strict'
import {coordinationState,monitorDrawings} from '../src/services/drawing-monitor.mjs'

const active=[{id:'a',status:'PROCESSING'}]
function setup(read) {
  const visibility=new EventTarget()
  const output=[],errors=[],timers=new Map()
  const stop=monitorDrawings({read,visibility,publish:d=>output.push(d),paused:m=>errors.push(m),
    schedule:(fn,ms)=>{timers.set(fn,ms);return fn},cancel:id=>timers.delete(id)})
  const next=async()=>{const [fn]=timers.keys();timers.delete(fn);await fn()}
  return {output,errors,timers,next,stop,visibility}
}
test('publishes completed sets once and stops after terminal statuses',async()=>{
  const final=[{id:'a',status:'COMPLETED'},{id:'b',status:'FAILED'}]
  const queue=[active,final]
  const state=setup(async()=>queue.shift())
  await state.next()
  await state.next()
  assert.deepEqual(state.output,[active,final])
  assert.equal(state.timers.size,0)
  assert.equal(coordinationState(final).failed,1)
  assert.equal(coordinationState(final).pending,0)
  assert.notEqual(coordinationState(final).revision,coordinationState(active).revision)
})
test('backs off and stops on repeated errors or overdue jobs',async()=>{
  for(const fail of [true,false]){
    const state=setup(async()=>{if(fail)throw Error('offline');return active})
    for(let i=0;i<(fail?3:32);i++) await state.next()
    assert.equal(state.errors.length,1)
    assert.equal(state.timers.size,0)
  }
})
test('hidden tabs pause, concurrent wakeups coalesce and unmounted requests cannot publish',async()=>{
  let finish,calls=0
  const state=setup(()=>new Promise(resolve=>{calls++;finish=resolve}))
  state.visibility.hidden=true
  await state.next()
  assert.equal(calls,0)
  state.visibility.hidden=false
  for(let i=0;i<2;i++) state.visibility.dispatchEvent(new Event('visibilitychange'))
  assert.equal(calls,1)
  state.stop()
  finish(active)
  await Promise.resolve()
  assert.equal(state.output.length,0)
  assert.equal(state.timers.size,0)
})
