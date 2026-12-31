import { useState } from 'react'
import { Button } from '../ui/Button'
import { evaluateDrawing, labels, readReference, referenceFile } from '../../services/drawing-benchmark.mjs'
import './DrawingBenchmark.css'

function download(name,data) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  a.download=name+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

function rate({correct,present}) {
  return present ? (100*correct/present).toFixed(1)+'% ('+correct+'/'+present+')' : 'No scored values'
}

function Breakdown({groups,heading}) {
  return <details>
    <summary>{heading}</summary>
    {Object.entries(groups).map(([key,stats])=><p key={key}>
      <strong>{labels[key] ?? key}</strong> · {rate(stats)} · {stats.extra} unexpected · {stats.labelled-stats.graded} unavailable
    </p>)}
  </details>
}

export function DrawingBenchmark({drawing}) {
  const sheets=drawing.sheetIndex?.sheets ?? []
  const [values,setValues]=useState({})
  const [pageId,setPageId]=useState('')
  const [show,setShow]=useState(false)
  const [error,setError]=useState('')
  const [reading,setReading]=useState(false)
  if (!sheets.length) return null
  const page=sheets.find(s=>s.pageId===pageId) ?? sheets[0]
  const fields=values[page.pageId] ?? {}
  const report=evaluateDrawing(sheets,values)
  const stats=report.summary
  const totalPages=drawing.sheetIndex.summary?.totalPages ?? sheets.length
  const total=totalPages*Object.keys(labels).length
  function change(key,value) {
    setValues({...values,[page.pageId]:{...fields,[key]:value}})
    setShow(false)
    setError('')
  }
  async function load(event) {
    const file=event.target.files[0]
    event.target.value=''
    if (!file) return
    setReading(true)
    setError('')
    try {
      if (file.size>2000000) throw Error('Choose a reference under 2 MB.')
      const next=readReference(await file.text(),drawing.id,sheets)
      if (stats.labelled && !window.confirm('Replace your current reference answers?')) return
      setValues(next)
      setShow(false)
    } catch(err) {
      setError(err instanceof SyntaxError?'Invalid JSON. Choose a downloaded reference.':err.message)
    } finally {setReading(false)}
  }
  return <details className="drawing-benchmark">
    <summary>Drawing accuracy benchmark</summary>
    <p>Read the original title block independently. Enter the printed values, tick Absent for a verified blank or leave a field empty to skip it. This compares the original extraction, even after corrections.</p>
    <p>Answers stay in this tab. Download your reference before leaving to reuse it on this drawing.</p>
    <fieldset disabled={reading}>
      <legend>Reference answers</legend>
      <div className="benchmark-tools">
        <select aria-label="Benchmark page" value={page.pageId} onChange={e=>setPageId(e.target.value)}>
          {sheets.map(s=><option key={s.pageId} value={s.pageId}>PDF page {s.pageNumber}</option>)}
        </select>
        <label>Load reference <input type="file" accept=".json" onChange={load}/></label>
      </div>
      <div className="benchmark-inputs">
        {Object.entries(labels).map(([key,label])=><div key={key}>
          <label>{label}<input type="text" maxLength={500} disabled={fields[key]===null} value={fields[key] ?? ''}
            aria-label={'Expected '+label} onChange={e=>change(key,e.target.value)}/></label>
          <label><input type="checkbox" checked={fields[key]===null} aria-label={label+' absent'}
            onChange={e=>change(key,e.target.checked?null:'')}/> Absent</label>
        </div>)}
      </div>
      <p role="status">{stats.labelled} of {total} fields labelled · {sheets.length} of {totalPages} pages indexed</p>
      <div className="benchmark-tools">
        <Button disabled={!stats.labelled} onClick={()=>setShow(true)}>Run benchmark</Button>
        <Button variant="secondary" disabled={!stats.labelled} onClick={()=>download('reference-'+drawing.id,referenceFile(drawing.id,sheets,values))}>Download reference</Button>
      </div>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {show && <section aria-label="Benchmark results">
      <h3>Expected values matched · {rate(stats)}</h3>
      <p>{stats.missing} missed · {stats.different} different · {stats.extra} unexpected · {stats.agreedBlank} correctly absent · {stats.labelled-stats.graded} unavailable</p>
      <p>Match rate includes labelled, nonblank answers with a recoverable extraction. Missing predictions count as misses. Case and whitespace are ignored. Verified blanks are reported separately.</p>
      <Breakdown groups={report.fields} heading="By field"/>
      <Breakdown groups={report.bands} heading="By confidence band"/>
      <details open>
        <summary>Differences and unavailable predictions</summary>
        {stats.labelled===stats.correct+stats.agreedBlank && <p>No differences in the labelled sample.</p>}
        {report.rows.filter(r=>!['Match','Both absent'].includes(r.outcome)).map(r=><article key={r.page+':'+r.key}>
          <strong>Page {r.page} · {labels[r.key]} · {r.outcome}</strong>
          <p>Expected · {r.expected ?? 'Absent'}<br/>Original · {r.outcome==='Unavailable'?'Unavailable':r.predicted ?? 'Missing'} · {r.band}</p>
        </article>)}
      </details>
      <Button variant="secondary" onClick={()=>download('benchmark-'+drawing.id,{
        version:1,drawingId:drawing.id,fileName:drawing.fileName,generatedAt:new Date().toISOString(),totalPages,total,
        indexed:sheets.length,...report
      })}>Export benchmark</Button>
    </section>}
  </details>
}
