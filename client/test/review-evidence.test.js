import assert from 'node:assert/strict'
import test from 'node:test'
import { filterFindings, findingsCsv, pageEvidence } from '../src/components/analysis/review-evidence.js'

const evidence = pageEvidence({
  pages: [1, 2, 3, 4].map(pageNumber => ({ pageNumber })),
  sheetIndex: { sheets: [{ pageNumber: 2, sheetNumber: 'A-102' }] },
  analysis: { rawOutput: { pageResults: [
    { pageNumber: 3, textOnly: true },
    { pageNumber: 1 },
    { pageNumber: 2, textOnly: true, scanned: true, truncated: true },
  ] } },
})

test('review source follows the page number and distinguishes missing data', () => {
  assert.deepEqual([...evidence.values()].map(item => item.source),
    ['Vision', 'OCR text', 'PDF text', 'Source unknown'])
  assert.equal(evidence.get(2).sheet, 'A-102')
  assert.ok(evidence.get(2).truncated)
  assert.equal(pageEvidence(null).size, 0)
})

const issues = [
  { id: 'dim', title: 'Door widths', page: 2, severity: 'Medium', confidence: 0.5,
    explanation: '850 mm, 650 mm', recommendation: 'Check "D02"' },
  { id: 'exit', title: 'Exit route', page: 1, severity: 'High', status: 'ACKNOWLEDGED' },
  { id: 'rev', title: 'Revision', page: 1, severity: 'High', status: 'RESOLVED', reviewerNote: 'As built' },
]
const filters = { statusFilter: 'ACTIVE', query: '', severity: 'ALL' }

test('filters retain original indices, prioritize open items and search reviewer notes', () => {
  assert.deepEqual(filterFindings(issues, filters).map(row => row.index), [1, 0])
  const decided = filterFindings(issues, { ...filters, statusFilter: 'DECIDED', query: ' AS BUILT ' })
  assert.deepEqual(decided.map(row => row.issue.id), ['rev'])
})

test('CSV contains only selected evidence, escapes quotes and omits artificial confidence', () => {
  const visible = filterFindings(issues, { ...filters, severity: 'medium', query: '850' })
  const csv = findingsCsv(visible.map(row => row.issue), evidence, 'DOCUMENTATION_REVIEW')
  assert.equal(csv.split('\r\n').length, 2)
  assert.match(csv, /"A-102","DOCUMENTATION_REVIEW","OCR text","Yes","850 mm, 650 mm","Check ""D02""",""/)
  assert.doesNotMatch(csv, /Exit route|0\.5/)
})

test('spreadsheet formula prefixes are neutralized even after whitespace', () => {
  const csv = findingsCsv([{ title: '=1+1', reviewerNote: '  @A1' }], evidence, 'TEST')
  assert.ok(csv.includes(`"'=1+1"`))
  assert.ok(csv.includes(`"'  @A1"`))
})
