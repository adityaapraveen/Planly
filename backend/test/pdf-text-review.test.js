import { APIConnectionTimeoutError } from 'openai'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { readScanText } from '../src/services/hosted-ocr.js'
import { reviewPdfText, isVisionOutage } from '../src/services/pdf-text-review.js'

const quote = 'Door D01 width TBD'
const issue = { quote, title: 'Door width unspecified', severity: 'Medium',
    explanation: 'Width marked TBD.', recommendation: 'Confirm D01 width.' }
const box = { x: 0.1, y: 0.1, width: 0.4, height: 0.1 }
const item = { text: quote, normalizedBounds: box }
const page = {
    pageNumber: 2, nativeText: 'A-101 Floor Plan ' + quote,
    nativeExtractionStatus: 'AVAILABLE', nativeArtifacts: { items: [item] }
}
const generate = async () => ({
    content: JSON.stringify({ sheetNumber: 'A-101', title: 'Imagined title', issues: [issue] }),
    model: 'fixture:free'
})
const review = options => reviewPdfText({ page, reviewMode: 'SUBMISSION_READINESS', generate, ...options })

test('fallback is limited to provider outages and capacity failures', () => {
    for (const status of [429, 500, 502, 503, 504]) assert.ok(isVisionOutage({ status }))
    assert.ok(isVisionOutage(new APIConnectionTimeoutError()))
    for (const status of [400, 401, 403, 404, 422]) assert.equal(isVisionOutage({ status }), false)
    assert.equal(isVisionOutage({ code: 'INVALID_AI_RESPONSE' }), false)
})

test('native review grounds the quote and sheet ID, rejects invented metadata and never scores', async () => {
    const result = await review()
    assert.equal(result.textOnly, true)
    assert.equal(result.score, undefined)
    assert.equal(result.model, 'fixture:free')
    assert.equal(result.sheetMetadata.sheetNumber.value, 'A-101')
    assert.equal(result.sheetMetadata.title.value, null)
    assert.deepEqual(result.issues[0].location, box)
    assert.equal(result.issues[0].page, 2)
    assert.equal(result.issues[0].hasLocation, true)
    const duplicate = await review({ page: { ...page, nativeArtifacts: { items: [item, item] } } })
    assert.equal(duplicate.issues[0].hasLocation, false)
})

test('unreadable pages, fabricated quotes and invalid JSON cannot become clean reviews', async () => {
    await assert.rejects(review({ page: {}, readScan: async () => '' }), /too little text/)
    await assert.rejects(review({ page: { ...page, nativeText: 'A-101 unrelated drawing text' } }), /cite/)
    await assert.rejects(review({ generate: async () => ({ content: '{}' }) }), /validated/)
})

test('OCR on a synthetic image works offline and identifies the text as OCR', async () => {
    const canvas = createCanvas(900, 220)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 900, 220)
    ctx.fillStyle = 'black'
    ctx.font = '48px sans-serif'
    ctx.fillText('A-101 FLOOR PLAN', 60, 75)
    ctx.fillText(quote, 60, 165)
    const readScan = () => readScanText(canvas.toBuffer('image/jpeg'))
    const result = await review({ page: { pageNumber: 1 }, readScan })
    assert.equal(result.scanned, true)
    assert.equal(result.issues[0].hasLocation, false)
    assert.match(result.issues[0].explanation, /^OCR/)
})
