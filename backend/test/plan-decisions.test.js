import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFloorPlan, parsePlanPrompt } from '../../shared/floor-plan.mjs'
import { proposeRevision } from '../../shared/plan-conversation.mjs'
import { changeRule } from '../../shared/plan-checks.mjs'
import { conceptExport, decisionPage, decisionsForRoom, evidenceLink, recordDecision } from '../../shared/plan-decisions.mjs'
import { interpretEdit } from '../src/services/plan-revision.service.js'

const plan = buildFloorPlan(parsePlanPrompt('2 bedrooms 1 bathroom on a 12 x 15 m plot'))
const parent = { plan }
const meta = {id:'child',parentId:'parent',actor:null,approvedAt:'2026-12-29T08:45:00Z',
  note:{rationale:'  Client requested a larger table  ',evidence:'https://example.org/brief#page=2'}}

test('only approval attaches memory, including affected neighbours, without modifying another branch', () => {
  const preview = proposeRevision(parent,{edit:'grow living by 10 cm'})
  assert.equal(preview.decisions,undefined)
  const result = recordDecision(parent,preview,meta)
  const [entry] = result.decisions
  assert.equal(entry.rationale,'Client requested a larger table')
  assert.equal(entry.evidence,meta.note.evidence)
  assert.equal(entry.actor,null)
  for (const room of plan.rooms.slice(0,2)) assert.deepEqual(decisionsForRoom(result.decisions,room.id),[entry])
  assert.deepEqual(decisionsForRoom(result.decisions,plan.rooms[2].id),[])
  const other = recordDecision(parent,proposeRevision(parent,{edit:'lock kitchen'}),{...meta,id:'sibling',note:null})
  assert.equal(other.decisions.length,1)
  assert.equal(other.decisions[0].rationale,null)
  assert.equal(parent.decisions,undefined)
})

test('room checks stay scoped and whole-plan checks apply to every room', () => {
  const rule = {kind:'min',roomId:plan.rooms[1].id,value:10}
  const first = recordDecision(parent,changeRule(parent,rule),{...meta,rule})
  const total = {kind:'max',value:150}
  const next = recordDecision(first,changeRule(first,total),{...meta,rule:total,id:'second'})
  assert.equal(decisionsForRoom(next.decisions,plan.rooms[0].id).length,1)
  assert.equal(decisionsForRoom(next.decisions,rule.roomId).length,2)
  assert.equal(first.focus,rule.roomId)
  assert.equal(next.focus,null)
  assert.equal(first.decisions.length,1)
})

test('bounded history pages follow parents without omissions or duplicates', () => {
  const records = [parent]
  for (let i=1;i<=42;i++) {
    const base = records.at(-1)
    const proposal = proposeRevision(base,{edit:i%2?'lock living':'unlock living'})
    records.push(recordDecision(base,proposal,{...meta,id:String(i),parentId:String(i-1)}))
  }
  const found = []
  let id = '42'
  while (id) {
    const page = decisionPage(records[id])
    assert.ok(page.entries.length<=20)
    found.push(...page.entries.map(d=>d.revisionId))
    id = page.older
  }
  assert.deepEqual(found,Array.from({length:42},(_,i)=>String(42-i)))
})

test('private metadata stays out of exports and model requests, and unsafe evidence is rejected', async () => {
  for (const value of ['http://example.org','javascript:alert(1)','https://a:b@example.org','bad']) assert.equal(evidenceLink(value),null)
  const saved = recordDecision(parent,proposeRevision(parent,{edit:'lock living'}),meta)
  const json = JSON.stringify(conceptExport(saved,'House'))
  assert.doesNotMatch(json,/larger table|example.org|decisions|conversation/)
  await interpretEdit(saved,{edit:'unlock living'},async ({userPrompt})=>{
    assert.doesNotMatch(userPrompt,/larger table|example.org/)
    return '{"edit":"unlock living"}'
  })
})
