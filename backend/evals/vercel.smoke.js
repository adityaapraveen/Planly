// Run from backend/ with node --env-file=.env evals/vercel.smoke.js.
// Uses a fresh local database, synthetic data, and no external AI calls.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { Client } from 'pg'

const url = new URL(process.env.DATABASE_URL)
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
const admin = new Client({ connectionString: url.href })
const db = 'planly_test_' + randomUUID().replaceAll('-', '')
await admin.connect()
await admin.query('CREATE DATABASE ' + db)
let server, prisma
try {
  url.pathname = '/' + db
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    DATABASE_URL_UNPOOLED: url.href,
    VERCEL: '1',
    NODE_ENV: 'test',
    OPENROUTER_API_KEY: 'fixture',
    OPENROUTER_MODEL: 'fixture:free',
  })
  execFileSync('node_modules/.bin/prisma', ['migrate', 'deploy'])
  execFileSync(process.execPath, ['evals/plan-api.smoke.js'], { stdio: 'inherit' })
  const { default: app } = await import('../src/vercel.js')
  prisma = (await import('../src/config/prisma.js')).prisma
  const { uploadProjectDrawing } = await import('../src/services/drawing.service.js')
  const { renderPdfPages } = await import('../src/services/pdf-render.service.js')
  const { createSignedAssetUrl } = await import('../src/utils/asset-url.js')
  const { extractNativePdfArtifacts } = await import('../src/services/native-pdf-extraction.service.js')
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  const get = (path) => fetch(origin + path)
  assert.equal((await get('/api/v1/health/ready')).status, 200)
  const signup = await fetch(origin + '/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Test user', email: 'planly@example.invalid', password: randomUUID() }),
  })
  assert.equal(signup.status, 201)
  assert.match(signup.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax/i)
  const {user,accessToken} = (await signup.json()).data
  const userId = user.id
  const project = await prisma.project.create({ data: { userId, name: 'Test' } })
  const buffer = Buffer.from(
    '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources <<>> >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF',
  )
  const file = { buffer, size: buffer.length, mimetype: 'application/pdf', originalname: 'test.pdf' }
  const drawing = await uploadProjectDrawing({ userId, projectId: project.id, file })
  const args = { drawingId: drawing.id, pdfPath: drawing.filePath }
  const [page] = await renderPdfPages(args)
  assert.equal((await renderPdfPages(args))[0].id, page.id)
  assert.equal((await extractNativePdfArtifacts(args)).length, 1)
  assert.equal(await prisma.drawingAsset.count(), 3)
  const original = await get(createSignedAssetUrl({ drawingId: drawing.id, assetType: 'drawing' }))
  assert.ok(buffer.equals(Buffer.from(await original.arrayBuffer())))
  const image = await get(createSignedAssetUrl({ drawingId: drawing.id, assetType: 'page', pageNumber: 1 }))
  assert.equal(image.headers.get('content-type'), 'image/jpeg')
  assert.equal((await get('/api/assets/drawings/' + drawing.id + '/file')).status, 403)
  const {contractorReview} = await import('../src/services/contractor-review.service.js')
  const endpoint = origin + '/api/projects/' + project.id + '/contractor-review'
  const headers = {'Content-Type':'application/json',Authorization:'Bearer '+accessToken}
  const libraryUrl = origin + '/api/projects/' + project.id + '/knowledge'
  const library = (method, body) => fetch(libraryUrl,{headers,method,body:JSON.stringify(body)})
  const pin = (current,selected) => library('PATCH',{current,selected})
  const standard = {title:'Finishes',citation:'Manual §2',kind:'STANDARD',content:'Identify all finish codes.',approved:true}
  assert.equal((await fetch(libraryUrl)).status,401)
  assert.equal((await library('POST',{...standard,approved:false})).status,400)
  const publish = async body => {
    const response = await library('POST',body)
    assert.equal(response.status,201)
    return (await response.json()).data.version
  }
  const v1 = await publish(standard)
  const preference = await publish({...standard,kind:'PREFERENCE',approved:false,content:'Past preference for terrazzo.'})
  assert.equal((await pin([],[preference.id])).status,400)
  assert.equal((await pin([],[v1.id])).status,200)
  const v2 = await publish({...standard,previousId:v1.id,content:'Use current specification.'})
  assert.equal(v2.version,2)
  assert.equal((await library('POST',{...standard,previousId:v1.id})).status,409)
  assert.equal((await pin([v1.id],[v1.id,v2.id])).status,400)
  assert.equal((await pin([],[v2.id])).status,409)
  const second = await prisma.project.create({data:{userId,name:'Second'}})
  const secondLibrary = (await (await fetch(origin+'/api/projects/'+second.id+'/knowledge',{headers})).json()).data
  assert.equal(secondLibrary.versions.length,3)
  assert.deepEqual(secondLibrary.selected,[])
  const peer = await prisma.user.create({data:{name:'Other firm',email:'other@example.invalid',password:randomUUID()}})
  const peerProject = await prisma.project.create({data:{name:'Private',userId:peer.id}})
  const {getLibrary,selectVersions,publishVersion} = await import('../src/services/firm-knowledge.service.js')
  assert.deepEqual((await getLibrary(peer.id,peerProject.id)).versions,[])
  await assert.rejects(getLibrary(peer.id,project.id),/Project not found/)
  await assert.rejects(selectVersions(peer.id,peerProject.id,{current:[],selected:[v1.id]}),/approved version/)
  await assert.rejects(publishVersion(peer,peerProject.id,{...standard,previousId:v1.id}),/Version not found/)
  const patch = body => fetch(endpoint,{method:'PATCH',headers,body:JSON.stringify(body)})
  assert.equal((await get('/api/projects/'+project.id+'/contractor-review')).status,401)
  assert.equal((await fetch(endpoint,{method:'POST',headers,body:'{}'})).status,422)
  await prisma.drawing.update({where:{id:drawing.id},data:{status:'COMPLETED'}})
  await prisma.drawingPage.update({where:{id:page.id},data:{nativeText:'Finish to be confirmed',nativeExtractionStatus:'AVAILABLE'}})
  const options = {userId,projectId:project.id,run:true}
  await assert.rejects(contractorReview({...options,userId:randomUUID()}),/Project not found/)
  const {openrouterProvider} = await import('../src/services/ai/providers/openrouter.provider.js')
  const originalGenerate = openrouterProvider.generateText
  let review
  try {
    openrouterProvider.generateText = async ({userPrompt,textReview}) => {
      assert.equal(textReview,true)
      assert.equal(JSON.parse(userPrompt)[0].kind,'Requirement')
      assert.match(userPrompt,/Finish to be confirmed/)
      assert.match(userPrompt,/Identify all finish codes/)
      assert.doesNotMatch(userPrompt,/terrazzo|current specification/)
      return JSON.stringify({items:[{
        status:'AMBIGUOUS',question:'Which finish should be priced?',reason:'The finish is pending.',
        citations:[{source:'S1',quote:'Finish to be confirmed'},{source:'K1',quote:'Identify all finish codes.'}]
      }]})
    }
    const generated = await fetch(endpoint,{method:'POST',headers,body:'{}'})
    assert.equal(generated.status,201)
    review = (await generated.json()).data.review
    assert.equal(review.report.mode,'AI')
  } finally {
    openrouterProvider.generateText = originalGenerate
  }
  assert.equal(review.report.items[0].citations[0].drawingId,drawing.id)
  assert.equal(review.report.items[0].citations[1].version,1)
  assert.equal(review.report.requirements[0].cited,true)
  const latest = async()=> (await (await fetch(endpoint,{headers})).json()).data
  assert.equal((await latest()).review.id,review.id)
  const edit = {id:review.id,version:1,drafts:['Please confirm the required finish.']}
  assert.equal((await patch({...edit,items:[]})).status,400)
  assert.equal((await patch(edit)).status,200)
  assert.equal((await patch(edit)).status,409)
  assert.deepEqual((await latest()).review.report.drafts,edit.drafts)
  assert.equal((await pin([v1.id],[v2.id])).status,200)
  assert.equal((await latest()).stale,true)
  assert.equal((await pin([v2.id],[v1.id])).status,200)
  assert.equal((await latest()).review.id,review.id)
  console.log('Firm knowledge isolation, version history, project selection and AI citations passed')
  await prisma.drawingPage.update({where:{id:page.id},data:{nativeText:'Finish confirmed'}})
  assert.equal((await latest()).stale,true)
  assert.equal((await patch({...edit,version:2})).status,409)
  const replacement = await prisma.drawing.create({data:{
    projectId:project.id,revisionOfId:drawing.id,fileName:'revision.pdf',filePath:'fixture',
    mimeType:'application/pdf',size:1,status:'COMPLETED',
    pages:{create:{pageNumber:1,imageName:'p1',imagePath:'fixture',nativeText:'Revised finish schedule',nativeExtractionStatus:'AVAILABLE'}}
  }})
  let seen
  try {
    openrouterProvider.generateText = async ({userPrompt}) => {
      seen = userPrompt
      await prisma.drawingPage.updateMany({where:{drawingId:replacement.id},data:{nativeText:'Another finish schedule'}})
      return '{"items":[]}'
    }
    assert.equal((await fetch(endpoint,{method:'POST',headers,body:'{}'})).status,409)
    assert.match(seen,/Revised finish schedule/)
    assert.doesNotMatch(seen,/Finish confirmed/)
  } finally { openrouterProvider.generateText = originalGenerate }
  const scopeUrl = id => origin+'/api/projects/'+id+'/scope'
  const saveScope = (body,id=project.id) => fetch(scopeUrl(id),{headers,method:'PUT',body:JSON.stringify(body)})
  const term = {id:randomUUID(),name:'Floor plans',source:'Agreement §2',allowance:2}
  const change = {id:randomUUID(),date:'2026-12-29',request:'Change entrance',source:'Email #3',
    termId:term.id,round:3,work:'Revised layout',logged:120,invoiced:60,paid:0,decision:'Pending',reason:''}
  const register = {version:0,terms:[term],entries:[change]}
  assert.equal((await fetch(scopeUrl(project.id))).status,401)
  assert.equal((await saveScope(register,peerProject.id)).status,404)
  assert.equal((await fetch(scopeUrl(peerProject.id),{headers})).status,404)
  for (const invalid of [{paid:61},{termId:randomUUID()},{decision:'Additional'},{logged:-1},{work:''}])
    assert.equal((await saveScope({...register,entries:[{...change,...invalid}]})).status,400)
  const firstSaves = await Promise.all([saveScope(register),saveScope(register)])
  assert.deepEqual(firstSaves.map(r=>r.status).sort(),[200,409])
  assert.equal((await saveScope({...register,version:1})).status,200)
  assert.equal((await saveScope({...register,version:1})).status,409)
  assert.deepEqual((await (await fetch(scopeUrl(project.id),{headers})).json()).data,{...register,version:2})
  console.log('Scope register ownership, validation, concurrency and persistence passed')
  const coordinationUrl = id => origin+'/api/projects/'+id+'/coordination'
  assert.equal((await fetch(coordinationUrl(project.id))).status,401)
  assert.equal((await fetch(coordinationUrl(peerProject.id),{headers})).status,404)
  const currentPage = await prisma.drawingPage.findFirst({where:{drawingId:replacement.id}})
  const metadata = {fieldConfidence:{},evidence:{},reviewStatus:'CONFIRMED'}
  await prisma.drawingPage.update({where:{id:currentPage.id},data:{
    nativeText:'Door D01 width 900 mm',
    sheet:{create:{...metadata,sheetNumber:'A101',discipline:'Architectural'}}
  }})
  await prisma.drawing.create({data:{
    projectId:project.id,fileName:'structures.pdf',filePath:'fixture',mimeType:'application/pdf',size:1,status:'COMPLETED',
    pages:{create:{pageNumber:1,imageName:'s1',imagePath:'fixture',nativeText:'Door D01 width 1000 mm',
      nativeExtractionStatus:'AVAILABLE',sheet:{create:{...metadata,sheetNumber:'S101',discipline:'Structural'}}}}
  }})
  const comparison = await (await fetch(coordinationUrl(project.id),{headers})).json()
  assert.equal(comparison.data.total,2)
  assert.equal(comparison.data.rows[0].delta,100)
  console.log('Coordination isolation, current revisions and evidence passed')
  const siteUrl = id => origin+'/api/projects/'+id+'/site-checks'
  const saveSite = body => fetch(siteUrl(project.id),{method:'POST',headers,body:JSON.stringify(body)})
  await prisma.drawingPage.update({where:{id:currentPage.id},data:{imagePath:page.imagePath}})
  const evidence = {requestId:randomUUID(),calibration:{a12:9000,a14:9000},sheet:"A101",revision:null,pageId:currentPage.id,date:'2025-01-01',reference:'East wall',confirmed:true,approval:'Issued A',
    digest:'b'.repeat(64),width:1800,height:1800,threshold:10,
    pairs:[[0,0],[1,0],[1,1],[0,1],[.2,.3],[.75,.8],[.5,.5]].map((drawing,i)=>({
      drawing,photo:i===6?[.55,.5]:drawing
    }))}
  assert.equal((await fetch(siteUrl(peerProject.id),{headers})).status,404)
  assert.equal((await saveSite({...evidence,confirmed:false})).status,400)
  assert.equal((await saveSite({...evidence,pageId:page.id})).status,409)
  assert.equal((await saveSite({...evidence,pageId:randomUUID()})).status,404)
  assert.equal((await saveSite({...evidence,revision:"other"})).status,409)
  assert.equal((await saveSite({...evidence,calibration:undefined,width:1600})).status,409)
  assert.equal((await saveSite({...evidence,calibration:{a12:9000,a14:6000}})).status,400)
  const [savedSite,retry]=await Promise.all([saveSite(evidence),saveSite(evidence)])
  assert.equal(retry.status,201)
  assert.equal((await saveSite({...evidence,reference:'Changed'})).status,409)
  assert.equal(savedSite.status,201)
  assert.equal((await savedSite.json()).data.check.evidence.findings[0].status,'Possible deviation')
  const history=async()=> (await (await fetch(siteUrl(project.id),{headers})).json()).data.checks
  const records=await history()
  assert.equal(records.length,1)
  assert.equal(records[0].id,evidence.requestId)
  assert.equal(records[0].evidence.unit,'mm')
  assert.ok(Math.abs(records[0].evidence.findings[0].offset-450)<0.001)
  assert.equal(records[0].stale,false)
  await prisma.sheet.updateMany({where:{pageId:currentPage.id},data:{revision:'B'}})
  assert.equal((await history())[0].stale,true)
  console.log('Site check ownership, revision changes, geometry and history passed')
  const reportSheet=async()=> (await (await fetch(origin+'/api/drawings/'+replacement.id+'/report',{headers})).json()).data.drawing.sheetIndex.sheets[0]
  const before=await reportSheet()
  for(const sheetNumber of ['A102','A103']){
    const editSheet=await fetch(origin+'/api/sheets/'+before.id,{method:'PATCH',headers,body:JSON.stringify({sheetNumber})})
    assert.equal(editSheet.status,200)
    const after=await reportSheet()
    assert.equal(after.sheetNumber,sheetNumber)
    assert.equal(after.fieldConfidence.sheetNumber,null)
    assert.equal(after.quality.fields.sheetNumber.corrected,true)
    assert.equal(after.quality.fields.sheetNumber.prediction.value,'A101')
  }
  console.log('Original extraction persisted through repeated reviewer edits')
  await prisma.project.delete({ where: { id: project.id } })
  assert.equal(await prisma.siteCheck.count(),0)
  assert.equal(await prisma.projectScope.count(),0)
  assert.equal(await prisma.contractorReview.count({where:{projectId:project.id}}),0)
  console.log('Contractor review ownership, citations, versioned drafts and stale evidence checks passed')
  assert.equal(await prisma.drawingAsset.count(), 0)
  console.log('Vercel account, migrations, private PDF storage, rendering and deletion passed')
} finally {
  server?.close()
  await prisma?.$disconnect()
  await admin.query('DROP DATABASE ' + db)
  await admin.end()
}
