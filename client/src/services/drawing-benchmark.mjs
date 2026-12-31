export const labels = {
  sheetNumber:'Sheet number',title:'Sheet title',discipline:'Discipline',revision:'Revision',issueDate:'Issue date'
}
const normalized = text => (text ?? '').trim().replace(/\s+/g,' ').toUpperCase()

// No property means unlabelled. Explicit null means verified absence.
export function readReference(text,drawingId,sheets) {
  const doc=JSON.parse(text)
  if (doc?.version!==1 || doc.drawingId!==drawingId || !Array.isArray(doc.pages))
    throw Error('Choose a Planly reference for this drawing.')
  const allowed=new Map(sheets.map(sheet=>[sheet.pageId,sheet.pageNumber]))
  const values={}
  for (const page of doc.pages) {
    if (!page || !allowed.has(page.id) || allowed.get(page.id)!==page.number || Object.hasOwn(values,page.id))
      throw Error('Unknown, changed or duplicate reference page.')
    if (!page.fields || typeof page.fields!=='object' || Array.isArray(page.fields))
      throw Error('Each reference page needs a fields object.')
    values[page.id]={}
    for (const [key,value] of Object.entries(page.fields)) {
      if (!Object.hasOwn(labels,key) || (value!==null &&
          (typeof value!=='string' || !value.trim() || value.length>500)))
        throw Error('Use a supported field with a nonempty value or null for verified absence.')
      values[page.id][key]=value
    }
  }
  return values
}

export function referenceFile(drawingId,sheets,values) {
  return {version:1,drawingId,pages:sheets.map(s=>({
    id:s.pageId,number:s.pageNumber,
    fields:Object.fromEntries(Object.entries(values[s.pageId] ?? {}).filter(([,v])=>v===null || normalized(v)))
  }))}
}

function summarize(rows) {
  const graded=rows.filter(r=>r.outcome!=='Unavailable')
  const correct=graded.filter(r=>r.outcome==='Match').length
  const present=graded.filter(r=>r.expected!==null).length
  const agreedBlank=graded.filter(r=>r.outcome==='Both absent').length
  return {labelled:rows.length,graded:graded.length,correct,present,agreedBlank,
    missing:graded.filter(r=>r.outcome==='Missed').length,
    extra:graded.filter(r=>r.outcome==='Unexpected').length,
    different:graded.filter(r=>r.outcome==='Different').length}
}

export function evaluateDrawing(sheets,values) {
  const rows=[]
  for (const sheet of sheets) for (const key of Object.keys(labels)) {
    const expected=values[sheet.pageId]?.[key]
    if (expected!==null && !normalized(expected)) continue
    const quality=sheet.quality
    const field=quality?.fields[key]
    const predicted=field?.prediction?.value ?? null
    const outcome=!field?.prediction ? 'Unavailable'
      : expected===null ? (predicted ? 'Unexpected' : 'Both absent')
      : !predicted ? 'Missed'
      : normalized(predicted)===normalized(expected) ? 'Match' : 'Different'
    rows.push({page:sheet.pageNumber,key,expected,predicted,outcome,
      band:field?.band ?? 'Unavailable',score:field?.score ?? null,
      model:quality?.model,mode:quality?.mode,analysisId:quality?.analysisId,scoreVersion:quality?.version})
  }
  const group=by=>Object.fromEntries([...new Set(rows.map(r=>r[by]))].map(k=>[k,summarize(rows.filter(r=>r[by]===k))]))
  return {summary:summarize(rows),fields:group('key'),bands:group('band'),rows}
}
