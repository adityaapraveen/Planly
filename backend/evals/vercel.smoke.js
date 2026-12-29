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
    openrouterProvider.generateText = async ({userPrompt}) => {
      assert.match(userPrompt,/Finish to be confirmed/)
      return JSON.stringify({items:[{
        status:'AMBIGUOUS',question:'Which finish should be priced?',reason:'The finish is pending.',
        citations:[{source:'S1',quote:'Finish to be confirmed'}]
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
  const latest = async()=> (await (await fetch(endpoint,{headers})).json()).data
  assert.equal((await latest()).review.id,review.id)
  const edit = {id:review.id,version:1,drafts:['Please confirm the required finish.']}
  assert.equal((await patch({...edit,items:[]})).status,400)
  assert.equal((await patch(edit)).status,200)
  assert.equal((await patch(edit)).status,409)
  assert.deepEqual((await latest()).review.report.drafts,edit.drafts)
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
  await prisma.project.delete({ where: { id: project.id } })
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
