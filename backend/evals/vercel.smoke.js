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
  const userId = (await signup.json()).data.user.id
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
  await prisma.project.delete({ where: { id: project.id } })
  assert.equal(await prisma.drawingAsset.count(), 0)
  console.log('Vercel account, migrations, private PDF storage, rendering and deletion passed')
} finally {
  server?.close()
  await prisma?.$disconnect()
  await admin.query('DROP DATABASE ' + db)
  await admin.end()
}
