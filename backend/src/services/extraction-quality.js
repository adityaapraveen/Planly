export const metadataFields = ['sheetNumber','title','discipline','revision','issueDate']
export const correctionMarker = 'Corrected by a project user.'

// Keep the model output alongside field evidence so human edits never become
// predictions. Older records may have already lost individual corrected values.
export function extractionSnapshot(sheet, source = {}) {
  return {
    mode: source.mode ?? 'Legacy',
    model: source.model ?? null,
    analysisId: source.analysisId ?? null,
    fields: Object.fromEntries(metadataFields.map(key => {
      const evidence = sheet.evidence?.[key]
      if (evidence === correctionMarker) return [key,null]
      return [key,{
        value: sheet[key] ?? null,
        confidence: sheet.fieldConfidence?.[key] ?? null,
        evidence: evidence ?? null
      }]
    }))
  }
}

const normalize = s => s.normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase()
const lines = text => (text ?? '').slice(0,80000).split(/\r?\n/).map(normalize).filter(Boolean)
const labels = {
  sheetNumber: /^(?:SHEET|DRAWING|DWG)\s*(?:NO\.?|NUMBER|#)?\s*[:=-]?\s*/,
  revision: /^(?:REVISION|REV\.?)\s*[:=-]?\s*/,
  issueDate: /^(?:ISSUE DATE|DATE)\s*[:=-]?\s*/,
  discipline: /^DISCIPLINE\s*[:=-]?\s*/,
  title: /^(?:SHEET |DRAWING )?TITLE\s*[:=-]?\s*/
}

function supports(key,value,line) {
  if (labels[key].test(line) && line.replace(labels[key],'')===value) return true
  // Short codes such as "A" and "01" are common elsewhere in a drawing.
  if (value.length<3) return false
  if (line===value) return true
  return key==='sheetNumber' && line.startsWith(value+' - ')
}

export function extractionQuality(sheet,page) {
  const snapshot = sheet.evidence?._extraction ?? extractionSnapshot(sheet)
  const pdf = lines(page.nativeExtractionStatus==='AVAILABLE' ? page.nativeText : null)
  const ocr = lines(page.ocrStatus==='AVAILABLE' ? page.ocrText : null)
  const fields = {}
  for (const key of metadataFields) {
    const prediction=snapshot.fields[key]
    const corrected=sheet.evidence?.[key]===correctionMarker
    const value=normalize(prediction?.value ?? '')
    const matches=[]
    if (value) {
      for (const [source,rows] of [['PDF',pdf],['OCR',ocr]]) {
        const line=rows.find(row=>supports(key,value,row))
        if (line) matches.push({source,line:line.slice(0,200)})
      }
    }
    const confidence=prediction?.confidence
    const valid=Number.isFinite(confidence) && confidence>=0 && confidence<=1
    // Evidence-weighted review priority, never an estimated probability.
    const bonus=matches.length===2 ? 40 : matches[0]?.source==='PDF' ? 30 : matches.length ? 20 : 0
    const score=value && valid ? Math.round(60*confidence)+bonus : null
    const band=!prediction ? 'Unavailable' : !value ? 'Missing' : !valid ? 'Unscored'
      : score>=80 ? 'Supported' : score>=50 ? 'Review' : 'Low'
    fields[key]={prediction,corrected,matches,score,band}
  }
  return {version:1,mode:snapshot.mode,model:snapshot.model,analysisId:snapshot.analysisId,
    sources:[pdf.length && 'PDF',ocr.length && 'OCR'].filter(Boolean),fields}
}
