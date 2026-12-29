// Explicit integration check against a LOCAL database. Creates and removes only its own fixtures.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { app } from '../src/app.js'
import { config } from '../src/config/config.js'
import { prisma } from '../src/config/prisma.js'
import { signAccessToken } from '../src/utils/jwt.js'
import { runPlanJob } from '../src/services/plan-job.service.js'

if (!['localhost', '127.0.0.1'].includes(new URL(config.DATABASE_URL).hostname)) throw new Error('Integration smoke requires a local database')
const ids = [crypto.randomUUID(), crypto.randomUUID()]
const server = app.listen(0, '127.0.0.1')
await new Promise(resolve => server.once('listening', resolve))
const origin = `http://127.0.0.1:${server.address().port}`
const request = (path, userId = ids[0], options = {}) => fetch(`${origin}/api/plans${path}`, { ...options, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signAccessToken({userId})}` }, body: options.body ? JSON.stringify(options.body) : undefined })
try {
  for (const id of ids) await prisma.user.create({ data: { id, name: 'Plan smoke fixture', email: `${id}@example.invalid`, password: crypto.randomUUID() } })
  const prompt = 'A single floor 3 bedroom house with 2 bathrooms on an 18 x 24 m plot'
  const created = await request('/local', ids[0], { method: 'POST', body: { prompt } })
  assert.equal(created.status, 201)
  const record = (await created.json()).data.record
  assert.equal(record.status, 'COMPLETED')
  assert.ok(record.result.quality.rooms.length)
  assert.equal((await request(`/${record.id}`, ids[1])).status, 404)
  assert.equal((await request(`/${record.id}`, ids[1], { method: 'PATCH', body: { starred: true } })).status, 404)
  assert.equal((await request(`/${record.id}`, ids[0], { method: 'PATCH', body: { starred: true, title: 'Family concept' } })).status, 200)
  assert.equal((await (await request(`/${record.id}`)).json()).data.record.title, 'Family concept')
  const listed = (await (await request('')).json()).data.records
  assert.equal(listed.length, 1)
  assert.equal(listed[0].starred, true)
  const note = { rationale:'Protect the entrance', evidence:'https://example.org/brief#page=3' }
  const edit = { method: 'POST', body: {edit: 'Lock Living', note} }
  assert.equal((await request('/'+record.id+'/revisions', ids[1], edit)).status,404)
  assert.equal((await request('/'+record.id+'/interpret', ids[0], edit)).status,400)
  assert.equal((await request('/'+record.id+'/interpret', ids[1], {method:'POST', body:{edit:'Lock Living'}})).status,404)
  const revision = await request('/'+record.id+'/revisions',ids[0],edit)
  assert.equal(revision.status,201)
  const child = (await revision.json()).data.record
  const revised = (await (await request('/'+child.id)).json()).data.record.result
  const [decision] = revised.decisions
  assert.deepEqual(decision.actor,{id:ids[0],name:'Plan smoke fixture'})
  assert.equal(decision.rationale,note.rationale)
  assert.equal(decision.evidence,note.evidence)
  assert.equal(decision.approvedAt,child.createdAt)
  assert.equal(decision.revisionId,child.id)
  assert.equal(decision.parentId,record.id)
  assert.equal(decision.rooms[0].id,record.result.plan.rooms[0].id)
  assert.equal(revised.verification.outcomes[0].status,'Fulfilled')
  assert.equal(revised.conversation[0].edit,'Lock Living')
  const follow = await request('/'+child.id+'/revisions',ids[0],{
    method:'POST', body:{edit:'unlock it',instruction:'Allow changes to it again'}
  })
  assert.equal(follow.status,201)
  const updated = (await follow.json()).data.record.result
  assert.deepEqual(updated.decisions[1],decision)
  assert.equal(updated.verification.outcomes[0].status,'Unverified')
  assert.equal(updated.conversation.length,2)
  assert.equal(updated.conversation[1].instruction,'Allow changes to it again')
  assert.equal(updated.plan.rooms[0].locked,false)
  assert.equal((await request('/'+child.id,ids[1])).status,404)
  assert.equal(revised.parentId,record.id)
  assert.equal(revised.plan.rooms[0].locked,true)
  assert.ok(!(await (await request('/'+record.id)).json()).data.record.result.plan.rooms[0].locked)
  assert.equal((await request(`?cursor=${record.id}`, ids[1])).status, 404)
  assert.equal((await fetch(`${origin}/api/plans`)).status, 401)
  const rule = {kind:'position',roomId:record.result.plan.rooms[0].id}
  const apply = (id,body,owner=ids[0]) => request('/'+id+'/revisions',owner,{method:'POST',body})
  const missed = await apply(record.id,{edit:'lock living, unlock living, lock dining'})
  assert.equal(missed.status,422)
  assert.match(await missed.text(),/misses a requested change/)
  assert.equal((await apply(record.id,{edit:'lock dining',instruction:'lock living'})).status,422)
  assert.equal((await apply(record.id,{edit:'lock living',verification:{missed:false}})).status,400)
  for (const invalid of [{ actor:{id:ids[1]} }, { evidence:'javascript:alert(1)' }, { rationale:'x'.repeat(601) }]) {
    assert.equal((await apply(record.id,{edit:'lock living',note:invalid})).status,400)
  }
  assert.equal((await apply(record.id,{rule},ids[1])).status,404)
  assert.equal((await apply(record.id,{rule:{...rule,baseline:{x:10}}})).status,400)
  const checked = (await (await apply(record.id,{rule,note})).json()).data.record
  assert.equal(checked.result.decisions[0].rationale,note.rationale)
  assert.equal(checked.result.decisions.length,1)
  assert.equal(checked.result.rules[0].baseline.x,record.result.plan.rooms[0].x)
  const conflict = await apply(checked.id,{edit:'grow living by 10 cm'})
  assert.equal(conflict.status,422)
  assert.match(await conflict.text(),/fixed footprint/)
  assert.equal((await apply(checked.id,{edit:'grow living by 10 cm',rules:[]})).status,400)
  const removed = (await (await apply(checked.id,{rule:{...rule,remove:true}})).json()).data.record
  assert.equal((await apply(removed.id,{edit:'grow living by 10 cm'})).status,201)
  assert.equal((await (await request('/'+checked.id)).json()).data.record.result.rules.length,1)
  const job = await prisma.generatedPlan.create({ data: { userId: ids[0], title: 'Job fixture', mode: 'ai', prompt } })
  assert.equal((await request('/generate', ids[0], { method: 'POST', body: { prompt } })).status, 429)
  let calls = 0
  await runPlanJob(job.id, async () => { calls++; return record.result })
  await runPlanJob(job.id, async () => { calls++; return record.result })
  assert.equal(calls, 1, 'Completed job must not call the provider twice')
  assert.equal((await prisma.generatedPlan.findUnique({ where: { id: job.id } })).status, 'COMPLETED')
  const failed = await prisma.generatedPlan.create({ data: { userId: ids[0], title: 'Failure fixture', mode: 'ai', prompt } })
  await runPlanJob(failed.id, async () => { throw Error('provider-sensitive-details') })
  const failure = await prisma.generatedPlan.findUnique({ where: { id: failed.id } })
  assert.equal(failure.status, 'FAILED')
  assert.ok(!failure.error.includes('sensitive'))
  await prisma.generatedPlan.createMany({ data: Array.from({ length: 12 }, (_, i) => ({ id: crypto.randomUUID(), userId: ids[0], title: `Pagination ${i}`, prompt, mode: 'local', status: 'COMPLETED', result: record.result })) })
  const page1 = (await (await request('')).json()).data
  assert.equal(page1.records.length, 10)
  assert.ok(page1.nextCursor)
  const page2 = (await (await request(`?cursor=${page1.nextCursor}`)).json()).data
  assert.ok(page2.records.length > 0)
  assert.ok(!page1.records.some(a => page2.records.some(b => a.id === b.id)))
  await prisma.generatedPlan.createMany({ data: Array.from({ length: 8 }, () => ({ userId: ids[0], title: 'Daily quota fixture', prompt, mode: 'ai', status: 'COMPLETED', result: record.result })) })
  const dailyLimit = await request('/generate', ids[0], { method: 'POST', body: { prompt } })
  assert.equal(dailyLimit.status, 429)
  assert.match((await dailyLimit.json()).message, /Daily AI plan limit/)
  console.log('PASS: account isolation, canonical saving, favourites, pagination, quota admission, job claim/completion/failure and private errors')
} finally {
  await prisma.user.deleteMany({ where: { id: { in: ids } } })
  await new Promise(resolve => server.close(resolve))
  await prisma.$disconnect()
}
