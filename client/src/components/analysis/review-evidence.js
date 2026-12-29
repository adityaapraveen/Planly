const severityRank = { high: 3, medium: 2, low: 1 }

export function filterFindings(issues, { query, severity, statusFilter }) {
  const needle = query.trim().toLowerCase()
  return issues
    .map((issue, index) => ({ issue, index }))
    .filter(({ issue }) => {
      const status = issue.status || 'OPEN'
      const matchesStatus = statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && ['OPEN', 'ACKNOWLEDGED'].includes(status)) ||
        (statusFilter === 'DECIDED' && ['RESOLVED', 'DISMISSED'].includes(status))
      const haystack = [issue.title, issue.category, issue.explanation, issue.recommendation,
        issue.reviewReason, issue.reviewerNote].join(' ').toLowerCase()
      return matchesStatus && (severity === 'ALL' || issue.severity?.toLowerCase() === severity) &&
        (!needle || haystack.includes(needle))
    })
    .sort((left, right) => {
      const statusDelta = Number(['RESOLVED', 'DISMISSED'].includes(left.issue.status)) -
        Number(['RESOLVED', 'DISMISSED'].includes(right.issue.status))
      if (statusDelta !== 0) return statusDelta
      const severityDelta = (severityRank[String(right.issue.severity).toLowerCase()] || 0) -
        (severityRank[String(left.issue.severity).toLowerCase()] || 0)
      if (severityDelta !== 0) return severityDelta
      return Number(right.issue.confidence || 0) - Number(left.issue.confidence || 0)
    })
}

export function pageEvidence(drawing) {
  const sheets = new Map(drawing?.sheetIndex?.sheets?.map(sheet => [sheet.pageNumber, sheet]))
  const results = new Map(drawing?.analysis?.rawOutput?.pageResults?.map(page => [page.pageNumber, page]))
  return new Map((drawing?.pages ?? []).map(({ pageNumber }) => {
    const result = results.get(pageNumber)
    const source = !result ? 'Source unknown' : result.scanned ? 'OCR text' : result.textOnly ? 'PDF text' : 'Vision'
    return [pageNumber, {
      source,
      limited: !!result?.textOnly,
      truncated: !!result?.truncated,
      sheet: sheets.get(pageNumber)?.sheetNumber || '',
    }]
  }))
}

function csvCell(value) {
  const text = String(value ?? '')
  // PDF labels, AI responses and reviewer notes can all contain spreadsheet formulas.
  const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function findingsCsv(issues, evidence, reviewMode) {
  const headers = ['Finding ID', 'Title', 'Severity', 'Category', 'Page', 'Sheet', 'Review mode',
    'Page source', 'Text truncated', 'Evidence and explanation', 'Recommendation', 'Model confidence',
    'Status', 'Reviewer rationale', 'Reviewer note', 'Reviewed at']
  const rows = issues.map(issue => {
    const page = evidence.get(issue.page)
    return [issue.id, issue.title, issue.severity, issue.category, issue.page, page?.sheet, reviewMode,
      page?.source, page?.limited ? (page.truncated ? 'Yes' : 'No') : '', issue.explanation,
      issue.recommendation, page?.limited ? '' : issue.confidence, issue.status || 'OPEN',
      issue.reviewReason, issue.reviewerNote, issue.reviewedAt]
  })
  return [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')
}
