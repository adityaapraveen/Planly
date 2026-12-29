import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewScope,scopeReport} from '../src/services/scope-review.mjs'

const terms = [{id:'a',name:'Plans',source:'Agreement §1',allowance:2}]
const work = {request:'Entrance',source:'RFI #2',date:'2026-12-28',termId:'a',round:2,logged:150,invoiced:90,paid:30,decision:'Pending'}
test('a repeated revision number consumes no additional rounds',()=>{
  const rows = reviewScope({terms,entries:[work,work,{...work,round:3},{...work,termId:null}]})
  assert.deepEqual(rows.map(r=>r.candidate),[false,false,true,true])
  assert.equal(rows[0].unbilled,60)
  assert.equal(rows[0].outstanding,60)
})
test('review decisions override automatic flags without hiding the original evidence',()=>{
  const rows = reviewScope({terms,entries:['Included','Waived','Additional'].map(decision=>({...work,round:3,decision,reason:'Meeting 4'}))})
  assert.deepEqual(rows.map(r=>r.candidate),[false,false,true])
  assert.ok(reviewScope({terms,entries:[{...work,decision:'Additional'}]})[0].candidate)
  const text = scopeReport('Test',3,rows.slice(0,1))
  for (const expected of ['Agreement §1','RFI #2','Meeting 4','Revision 3 exceeds 2','Unbilled 1h 0m','Invoiced and unpaid 1h 0m'])
    assert.ok(text.includes(expected))
  assert.ok(!text.includes('Waived'))
})
