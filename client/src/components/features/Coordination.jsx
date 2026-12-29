import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Layers3 } from 'lucide-react'
import { getCoordination } from '../../services/project.service'
import { compareSolids, solidHeader } from '../../../../shared/coordination-solids.mjs'
import { Button } from '../ui/Button'
import './Coordination.css'

const href = s => '/drawings/' + s.drawingId + '/report?page=' + s.page
const label = s => [s.discipline || 'Unknown discipline',s.sheet,s.revision && 'Rev '+s.revision,s.fileName,'p. '+s.page].filter(Boolean).join(' · ')
function download(name,text) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
  a.download = name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

function sourceText(side,sheets) {
  const sheet = sheets[side.index]
  return [label(sheet), side.frame ? 'CSV coordinates' : sheet.source, ...side.quotes, new URL(href(sheet),window.location.origin).href].join('\n')
}

function measurement(row) {
  if (row.spans) return row.spans.join(' × ') + ' mm along X, Y, Z'
  return row.delta ? 'Difference of ' + row.delta + ' ' + row.unit : ''
}

function Source({side,sheet,solid}) {
  return (
    <Link to={href(sheet)} target="_blank" rel="noopener noreferrer">
      <strong>{label(sheet)} ↗</strong>
      <small>{solid ? 'CSV coordinates' : sheet.source}{!sheet.reviewed && ' · Check metadata'}{sheet.inferred && ' · Discipline inferred'}</small>
      {side.quotes.map(quote => <q key={quote}>{quote}</q>)}
      {side.total > side.quotes.length && <small>Showing first three of {side.total} values.</small>}
    </Link>
  )
}

function Results({report}) {
  const [filter,setFilter] = useState('All')
  const [trade,setTrade] = useState('All')
  const [solid,setSolid] = useState(null)
  const [error,setError] = useState('')
  const {sheets,rows,total,omitted,unpaired} = report
  const trades = [...new Set(sheets.map(s => s.discipline).filter(Boolean))]
  const combined = [...(solid?.rows ?? []),...rows]
  const visible = combined.filter(row => (filter === 'All' || row.status === filter)
    && (trade === 'All' || [row.left,row.right].some(side=>sheets[side.index].discipline === trade)))

  async function importCsv(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setSolid(null)
    setError('')
    try {
      if (sheets.length < total) throw Error('Cannot verify unique sheet numbers beyond the 80-page limit.')
      if (file.size > 128000) throw Error('Choose a CSV under 128 KB.')
      setSolid(compareSolids(await file.text(),sheets))
      setFilter('All')
      setTrade('All')
    } catch (err) { setError(err.message) }
  }
  function exportReport() {
    const body = visible.map(row => [
      row.status+' · '+row.tag+' · '+row.field,measurement(row),
      sourceText(row.left,sheets),sourceText(row.right,sheets)
    ].join('\n')).join('\n\n')
    download('coordination.txt',[
      'Coordination review · '+visible.length+' displayed comparisons',
      'Text comparisons require confirmation. Solid overlaps apply only to supplied rectangular solids.',
      'Pages sampled '+sheets.length+' of '+total+' · Unpaired tags and fields '+unpaired+' · Omitted comparisons '+omitted,
      solid ? solid.overlaps + " overlaps in " + solid.tested + " tested pairs, up to 150 shown before filtering." : "",
      body
    ].join('\n'))
  }
  return (
    <div className="coord-results">
      <p>{trades.length} disciplines · {sheets.length} of {total} current pages · {unpaired} tag and field combinations without a second discipline</p>
      <details>
        <summary>Sheet coverage and corrections</summary>
        <p>Open a report to correct its sheet number or discipline, then rerun. Only completed drawings without a completed successor are included.</p>
        {sheets.map(s => <Link key={s.drawingId+':'+s.page} to={href(s)} target="_blank" rel="noopener noreferrer">
          {label(s)} · {s.source || 'No text'} · {s.count} declarations{s.inferred && ' · Inferred'}{s.truncated && ' · Partial'} ↗
        </Link>)}
      </details>
      {(sheets.length < total || omitted > 0 || sheets.some(s=>s.truncated)) &&
        <p role="alert">Partial coverage. Limits are 80 pages, 40,000 characters and 150 declarations per page. {omitted} text comparisons omitted.</p>}
      {!rows.length && <p>No comparable declarations found. Check sheet disciplines and tags. This does not establish a clash-free design.</p>}
      <details>
        <summary>Check 3D solids from CSV</summary>
        <p>Use exact axis-aligned rectangular solids in one shared coordinate frame, with unique element IDs and confirmed sheet metadata. Coordinates stay in this browser. Touching faces are excluded. Bounding boxes alone cannot establish a physical clash.</p>
        <Button variant="secondary" onClick={()=>download('solids.csv',solidHeader+'\nA101,WALL-1,BASE,0,0,0,4000,200,3000\nM101,DUCT-1,BASE,500,-100,2400,900,400,2700\n')}>Download CSV template</Button>
        <label>Load solids <input type="file" accept=".csv" onChange={importCsv} /></label>
        {error && <p role="alert">{error}</p>}
        {solid && <p role="status">{solid.overlaps} overlaps in {solid.tested} cross-discipline pairs. Showing up to 150 overlaps.</p>}
      </details>
      {combined.length > 0 && <>
        <div className="coord-actions">
          <select aria-label="Filter comparisons" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="All">All results</option>
            {[...new Set(combined.map(r=>r.status))].map(status=><option key={status}>{status}</option>)}
          </select>
          <select aria-label="Filter discipline" value={trade} onChange={e=>setTrade(e.target.value)}>
            <option value="All">All disciplines</option>
            {trades.map(t=><option key={t}>{t}</option>)}
          </select>
          <Button disabled={!visible.length} variant="secondary" onClick={exportReport}>Download results ({visible.length})</Button>
        </div>
        <div className="coord-scroll">
          {!visible.length && <p>No results match both filters.</p>}
          {visible.map((row,i)=><article key={i}>
            <strong>{row.tag} · {row.field}</strong>
            <p data-status={row.status}>{row.status}{measurement(row) && ' · '+measurement(row)}</p>
            <div className="coord-pair">
              {[row.left,row.right].map(side=><Source key={side.index} side={side} sheet={sheets[side.index]} solid={!!row.spans} />)}
            </div>
          </article>)}
        </div>
      </>}
    </div>
  )
}

export function Coordination({projectId,ready}) {
  const [report,setReport] = useState(null)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  async function run() {
    setBusy(true)
    setReport(null)
    setError('')
    try { setReport((await getCoordination(projectId)).data) }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return (
    <section className="project-intelligence-section coordination" aria-label="Cross-discipline coordination">
      <div className="project-intelligence-title">
        <div className="project-intelligence-icon"><Layers3 /></div>
        <div><h2>Cross-discipline coordination</h2>
          <p>Compare levels, grids, openings and equipment across architectural, structural, electrical, plumbing and HVAC sheets.</p>
        </div>
      </div>
      <div className="coord-actions">
        <Button onClick={run} disabled={busy || !ready}>{busy ? 'Comparing…' : report ? 'Run again' : 'Compare sheets'}</Button>
        {!ready && <span>Complete a drawing analysis first.</span>}
        <details><summary>What gets compared?</summary>
          <p>Planly pairs identical tags and fields on different disciplines. Use one declaration per line, such as “Level L1 elevation 3 m”, “Grid A X 6000 mm”, “Door D01 width 900 mm” or “AHU-1 power 5 kW”. Check OCR, location and datum before acting. Text cannot verify a geometric clash.</p>
        </details>
      </div>
      {error && <p role="alert">{error}</p>}
      {report && <Results report={report} />}
    </section>
  )
}
