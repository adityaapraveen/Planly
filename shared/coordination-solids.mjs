// Local-only import for explicit axis-aligned rectangular solids. Coordinates
// are integers in millimetres, never inferred from PDF pixels or page scale.
export const solidHeader = 'sheet,element,frame,x_min_mm,y_min_mm,z_min_mm,x_max_mm,y_max_mm,z_max_mm'
export function compareSolids(text, sheets) {
  if (text.length > 128000) throw Error('Choose a CSV under 128 KB.')
  const [header,...lines] = text.trim().split(/\r?\n/)
  if (header !== solidHeader || lines.length < 2 || lines.length > 400)
    throw Error('Use the template header and 2–400 solid rows.')
  const ids = new Set()
  const solids = lines.map((line,i) => {
    const [sheet,element,frame,...bounds] = line.split(',').map(cell => cell.trim())
    const label = 'CSV row ' + (i+2) + ' · '
    if (![sheet,element,frame].every(v => /^[a-z0-9._-]{1,60}$/i.test(v ?? '')))
      throw Error(label + 'Use simple sheet, element and coordinate frame IDs.')
    const index = sheets.findIndex(s => s.sheet?.toUpperCase() === sheet.toUpperCase())
    if (index < 0 || !sheets[index].discipline || sheets.filter(s=>s.sheet?.toUpperCase()===sheet.toUpperCase()).length !== 1)
      throw Error(label + 'Match exactly one indexed sheet with a known discipline.')
    if (!sheets[index].reviewed || sheets[index].inferred)
      throw Error(label + 'Confirm the sheet number and discipline in the drawing report first.')
    if (ids.has(element.toUpperCase())) throw Error(label + 'Use unique project element IDs.')
    ids.add(element.toUpperCase())
    if (bounds.length !== 6 || bounds.some(v => !/^-?\d{1,9}$/.test(v)))
      throw Error(label + 'Provide six integer coordinates in mm.')
    const coordinates = bounds.map(Number)
    const min = coordinates.slice(0,3), max = coordinates.slice(3)
    if (max.some((v,j)=>v<=min[j])) throw Error(label + 'Each maximum must exceed its minimum.')
    return {index,element,frame,min,max,quotes:[label + line],total:1}
  })
  if (new Set(solids.map(s=>s.frame)).size !== 1) throw Error('All solids must use the same coordinate frame.')
  const rows = []
  let tested = 0, overlaps = 0
  for (let i=0;i<solids.length;i++) for (let j=i+1;j<solids.length;j++) {
    const left = solids[i], right = solids[j]
    if (sheets[left.index].discipline === sheets[right.index].discipline) continue
    tested++
    const spans = left.min.map((v,k) => Math.min(left.max[k],right.max[k])-Math.max(v,right.min[k]))
    if (spans.some(span=>span<=0)) continue
    overlaps++
    if (rows.length < 150) rows.push({
      group:'Solids', tag:left.element+' / '+right.element, field:'overlap',
      status:'Verified solid overlap', spans, left, right
    })
  }
  if (!tested) throw Error('Provide solids from at least two different disciplines.')
  return {tested,overlaps,rows}
}
