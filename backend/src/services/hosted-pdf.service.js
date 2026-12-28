import { createCanvas } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { prisma } from '../config/prisma.js'
import { readAsset } from './local-storage.service.js'
import { AppError } from '../utils/AppError.js'
import { buildPageRegionDefinitions } from './high-resolution-region.service.js'

// Bound the amount of work and the number of vision calls per invocation.
async function withPdf(buffer, fn) {
  if (buffer.subarray(0, 5).toString() !== '%PDF-') throw new AppError('Invalid PDF header', 400)
  const task = getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, maxImageSize: 16000000 })
  try {
    const doc = await task.promise.catch(() => {
      throw new AppError('Cannot open this PDF. Check for damage or password protection.', 400)
    })
    if (!doc.numPages || doc.numPages > 3) throw new AppError('Upload one to three pages at a time.', 422)
    return await fn(doc)
  } finally {
    await task.destroy()
  }
}

export const validateHostedPdf = (buffer) => withPdf(buffer, (doc) => doc.numPages)

async function render(page, region) {
  const base = page.getViewport({ scale: 1 })
  const { x, y, width, height } = region || { x: 0, y: 0, width: 1, height: 1 }
  const scale = 1800 / Math.max(width * base.width, height * base.height)
  const viewport = page.getViewport({ scale })
  const canvas = createCanvas(
    Math.max(1, Math.round(width * viewport.width)),
    Math.max(1, Math.round(height * viewport.height)),
  )
  await page.render({
    canvasContext: canvas.getContext('2d'),
    viewport,
    transform: [1, 0, 0, 1, -x * viewport.width, -y * viewport.height],
  }).promise
  const content = await canvas.encode('jpeg', 87)
  if (content.length > 4000000) throw new AppError('Rendered page exceeds the hosted image limit', 413)
  return { content, pixelWidth: canvas.width, pixelHeight: canvas.height, dpi: Math.round(72 * scale) }
}

export async function renderHostedPdf(drawingId, pdfPath) {
  const rendered = await withPdf(await readAsset(pdfPath), async (doc) => {
    const pages = []
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await doc.getPage(pageNumber)
      const { width, height } = page.getViewport({ scale: 1 })
      const title = buildPageRegionDefinitions({ pageWidth: width, pageHeight: height }).find(
        (r) => r.kind === 'TITLE_BLOCK',
      )
      const imageName = drawingId + '-' + pageNumber + '.jpg'
      const full = await render(page)
      const crop = await render(page, title)
      const { key, kind, version, x, y, width: w, height: h } = title
      const region = {
        key,
        kind,
        version,
        x,
        y,
        width: w,
        height: h,
        status: 'AVAILABLE',
        dpi: crop.dpi,
        pixelWidth: crop.pixelWidth,
        pixelHeight: crop.pixelHeight,
        imageName: 'title-' + imageName,
        imagePath: 'db:title-' + imageName,
      }
      pages.push({ pageNumber, imageName, region, full, crop })
      page.cleanup()
    }
    return pages
  })
  // Commit all pages together so retries never mistake a partial render for a complete drawing.
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${drawingId}))`
      const existing = await tx.drawingPage.findMany({ where: { drawingId }, orderBy: { pageNumber: 'asc' } })
      if (existing.length) return existing
      const pages = []
      for (const { pageNumber, imageName, region, full, crop } of rendered) {
        const imagePath = 'db:' + imageName
        await tx.drawingAsset.createMany({
          data: [
            { drawingId, path: imagePath, content: full.content },
            { drawingId, path: region.imagePath, content: crop.content },
          ],
        })
        pages.push(
          await tx.drawingPage.create({
            data: { drawingId, pageNumber, imagePath, imageName, regions: { create: region } },
          }),
        )
      }
      return pages
    },
    { timeout: 30000 },
  )
}
