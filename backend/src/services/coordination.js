// Compare only complete, explicitly labelled declarations. A common tag is a
// review lead, never proof that two drawing elements occupy the same space.
const disciplines = new Map([
  ['Architectural', /^(a|arch|architecture|architectural)$/i],
  ['Structural', /^(s|str|struct|structural|structure)$/i],
  ['Electrical', /^(e|elec|electrical|electric)$/i],
  ['Plumbing', /^(p|pl|plumbing|sanitary)$/i],
  ['HVAC', /^(m|h|mech|hvac|mechanical|mechanical\s*[(\/]\s*hvac\)?)$/i]
])

function disciplineOf(page) {
  const label = page.discipline?.trim()
  const known = [...disciplines].find(([,pattern]) => pattern.test(label ?? ''))
  if (known) return known[0]
  if (label && !/^(unknown|other|unspecified)$/i.test(label)) return null
  const prefix = /^([ASEPMH])[-.]?\d/i.exec(page.sheetNumber?.trim() ?? '')?.[1]
  return [...disciplines].find(([,pattern]) => pattern.test(prefix ?? ''))?.[0] ?? null
}

const declaration = /^(?:(level|grid|opening|door|window|equipment)\s+)?([a-z0-9][a-z0-9._-]{0,30})\s+(elevation|el\.?|ffl|offset|spacing|width|height|depth|diameter|load|power|voltage|grid|level|room|x|y)(?:\s*[:=]\s*|\s+)(.+)$/i
const size = /^([+-]?\d{1,9}(?:\.\d{1,5})?)\s*(mm|cm|m|kw|w|v)$/i
const units = {mm:[1,'mm'],cm:[10,'mm'],m:[1000,'mm'],kw:[1000,'W'],w:[1,'W'],v:[1,'V']}

export function parseDeclaration(line) {
  if (line.length > 200) return null
  const parts = declaration.exec(line.trim())
  if (!parts) return null
  const tag = parts[2].toUpperCase()
  const kind = parts[1]?.toLowerCase()
  const field = parts[3].toLowerCase().replace(/^el\.?$/,'elevation')
  let group
  if (kind === 'level') group = 'Levels'
  else if (kind === 'grid') group = 'Grids'
  else if (['door','window','opening'].includes(kind) || (!kind && /^(D|W|OP)-?\d/.test(tag))) group = 'Openings'
  else if (kind === 'equipment' || (!kind && /^(AHU|FCU|PUMP|DB|RTU|EF|VAV|CH|WH|P)-?\d/.test(tag))) group = 'Equipment'
  else return null
  const key = { group, tag, field }
  if (['room','grid','level'].includes(field)) {
    if (!/^[a-z0-9][a-z0-9._/-]{0,30}$/i.test(parts[4]) || /^(tbc|tbd|na|n\/a|unknown)$/i.test(parts[4])) return null
    return {...key,value:parts[4].toUpperCase(),unit:''}
  }
  const match = size.exec(parts[4])
  if (!match) return null
  const [factor,unit] = units[match[2].toLowerCase()]
  const expected = field === 'voltage' ? 'V' : ['power','load'].includes(field) ? 'W' : 'mm'
  if (unit !== expected) return null
  const value = Math.round(Number(match[1])*factor*100000)/100000
  if (value <= 0 && !['x','y','offset','elevation','ffl'].includes(field)) return null
  return {...key,value,unit}
}

export function compareSheets(pages) {
  const groups = new Map()
  const sheets = pages.map((page,index) => {
    const discipline = disciplineOf(page)
    const pdf = page.nativeExtractionStatus === 'AVAILABLE' && page.nativeText?.trim()
    const ocr = page.ocrStatus === 'AVAILABLE' && page.ocrText?.trim()
    const source = pdf && (pdf.length >= 12 || !ocr) ? 'PDF' : ocr ? 'OCR' : null
    const text = source === 'PDF' ? page.nativeText : source === 'OCR' ? page.ocrText : ''
    const lines = text.slice(0,40001).split(/\r?\n/)
    if (text.length > 40000) lines.pop()
    let count = 0
    const seen = new Set()
    if (discipline) for (const raw of lines) {
      const quote = raw.trim()
      const fact = parseDeclaration(quote)
      if (!fact) continue
      const key = [fact.group,fact.tag,fact.field].join(':')
      const unique = key + ':' + fact.value
      if (seen.has(unique)) continue
      seen.add(unique)
      if (seen.size > 150) break
      if (!groups.has(key)) groups.set(key,[])
      groups.get(key).push({...fact,index,quote})
      count++
    }
    return {
      drawingId:page.drawingId, fileName:page.fileName, page:page.pageNumber,
      sheet:page.sheetNumber, revision:page.revision, discipline, source, count,
      inferred:!!discipline && !page.discipline?.trim()?.match(disciplines.get(discipline)),
      reviewed:['CONFIRMED','CORRECTED'].includes(page.reviewStatus),
      truncated:text.length>40000 || seen.size>150
    }
  })
  const differences = [], matches = []
  let unpaired = 0, omitted = 0
  for (const facts of groups.values()) {
    const bySheet = new Map()
    for (const fact of facts) {
      if (!bySheet.has(fact.index)) bySheet.set(fact.index,[])
      bySheet.get(fact.index).push(fact)
    }
    const entries = [...bySheet.values()]
    if (new Set(entries.map(row=>sheets[row[0].index].discipline)).size < 2) { unpaired++; continue }
    for (let a=0;a<entries.length;a++) for (let b=a+1;b<entries.length;b++) {
      const left = entries[a], right = entries[b]
      const {group,tag,field,unit} = left[0]
      if (sheets[left[0].index].discipline === sheets[right[0].index].discipline) continue
      const ambiguous = left.length>1 || right.length>1
      const same = !ambiguous && left[0].value === right[0].value
      const bucket = same ? matches : differences
      if (bucket.length >= 150) { omitted++; continue }
      const status = ambiguous ? 'Ambiguous' : same ? 'Matching text' : 'Suspected conflict'
      const delta = !ambiguous && unit ? Number(Math.abs(left[0].value-right[0].value).toFixed(5)) : null
      const side = rows => ({index:rows[0].index,quotes:rows.slice(0,3).map(r => r.quote),total:rows.length})
      bucket.push({group,tag,field,unit,status,delta,left:side(left),right:side(right)})
    }
  }
  return {sheets,unpaired,omitted,rows:[...differences,...matches]}
}
