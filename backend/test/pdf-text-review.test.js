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

const reply = issues => async () => ({
    content: JSON.stringify({ sheetNumber: null, title: null, issues }),
    model: 'fixture:free'
})

test('separate room labels cannot establish a conflict even if PDF extraction joins them', async () => {
    const labels = ['LIVING D01', 'KITCHEN D02']
    const result = await review({
        page: { ...page, nativeText: labels.join(' '), nativeArtifacts: { items: labels.map(text => ({ text })) } },
        generate: async input => {
            assert.deepEqual(JSON.parse(input.userPrompt).lines, labels)
            return reply([
                { ...issue, quote: labels.join(' ') },
                { ...issue, quote: labels[0], otherQuote: labels[1] }
            ])()
        }
    })
    assert.deepEqual(result.issues, [])
})

test('a quoted contradiction needs both statements and a shared subject', async () => {
    const first = 'Panel P12 shall remain'
    const second = 'Panel P12 shall be removed'
    const result = await review({
        page: { ...page, nativeText: [first, second].join('\n') },
        generate: reply([{ ...issue, quote: first, otherQuote: second }])
    })
    assert.equal(result.issues.length, 1)
    assert.ok(result.issues[0].explanation.includes(second))
    await assert.rejects(review({ generate: reply([{ ...issue, otherQuote: 'Invented text' }]) }), /cite/)
})

test('metric widths are compared per tag, citation order is deduplicated and the first entry is pinned', async () => {
    const first = 'DOOR D01 WIDTH 900 mm'
    const second = 'D01 width: 0.75 m'
    const lines = [first, 'D01 width 90 cm', second, 'D02 width 65 cm', 'D02 clear width 900 mm']
    const result = await review({
        page: { ...page, nativeText: lines.join('\n'), nativeArtifacts: {
            items: lines.map(text => ({ text, normalizedBounds: box }))
        } },
        generate: reply([{ ...issue, quote: second, otherQuote: first }])
    })
    assert.equal(result.issues.length, 1)
    assert.equal(result.issues[0].category, 'Door width check')
    assert.equal(result.issues[0].hasLocation, true)
    assert.match(result.issues[0].explanation, /900 mm.*0.75 m/)
})

test('OCR pairs two explicit dimensions without model help and ignores equivalent or unitless widths', async () => {
    const result = await review({
        page: { pageNumber: 2 }, generate: reply([]),
        readScan: async () => 'D02 width 850 mm\nD02 width 0.65 m\nD03 width 90 cm\nD03 width 900 mm\nD03 width 600'
    })
    assert.equal(result.issues.length, 1)
    assert.match(result.issues[0].explanation, /OCR.*850 mm.*0.65 m/)
    assert.equal(result.issues[0].hasLocation, false)
})

const emptyReview = async () => ({
    model:'fixture:free',content:JSON.stringify({sheetNumber:null,title:null,issues:[]})
})
test('labelled fallback extracts five exact fields from native text or OCR',async()=>{
    const values=['A101','Ground Floor Plan','Architectural','B','2026-12-01']
    const source=['Sheet No: A101','Title: Ground Floor Plan','Discipline: Architectural','Revision: B','Issue date: 2026-12-01'].join('\n')
    for(const scanned of [true,false]){
        const result=await review({page:scanned?{pageNumber:1}:{...page,nativeText:source},generate:emptyReview,readScan:async()=>source})
        const fields=['sheetNumber','title','discipline','revision','issueDate']
        assert.deepEqual(fields.map(k=>result.sheetMetadata[k].value),values)
        assert.equal(result.sheetMetadata.confidence,0.5)
        assert.ok(result.sheetMetadata.revision.evidence.includes(scanned?'OCR':'PDF text'))
    }
})
test('fallback abstains for conflicting revisions, adjacent labels, placeholders and truncated dates',async()=>{
    const nativeText='Rev: A\nRevision: B\nDiscipline:\nElectrical\nTitle: TBD\n'.padEnd(11980,'x')+'\nIssue Date: 2026-12-01'
    const {sheetMetadata}=await review({page:{...page,nativeText},generate:emptyReview})
    for(const name of ['revision','discipline','title','issueDate']) assert.equal(sheetMetadata[name].value,null)
})
test('fallback rejects an AI sheet ID found only inside a longer code',async()=>{
    const {sheetMetadata}=await review({page:{...page,nativeText:'A-1010 Floor Plan '+quote}})
    assert.equal(sheetMetadata.sheetNumber.value,null)
})
