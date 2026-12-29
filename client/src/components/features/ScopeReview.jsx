import { useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { Button } from '../ui/Button'
import { scopeRegister } from '../../services/project.service'
import { duration, reviewScope, scopeReport } from '../../services/scope-review.mjs'
import './ScopeReview.css'

const filters = {
  'All requests': () => true,
  'Potential extras': row => row.candidate,
  'Needs decision': row => row.decision === 'Pending',
  'Unbilled work': row => row.unbilled > 0,
  'Invoiced and unpaid': row => row.outstanding > 0
}

function download(text) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
  a.download = 'scope-review.txt'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

function Editor({editor,terms,submit,cancel,busy}) {
  const {kind,item} = editor
  const contract = kind === 'terms'
  return <form onSubmit={submit}>
    <fieldset disabled={busy}>
      <legend>{item.id ? 'Edit' : 'Add'} {contract ? 'deliverable' : 'request and work'}</legend>
      {contract ? <>
        <label>Deliverable<input name="name" required maxLength={120} defaultValue={item.name} placeholder="Ground floor plans" /></label>
        <label>Agreement reference<input name="source" required maxLength={250} defaultValue={item.source} placeholder="Signed proposal, section 4" /></label>
        <label>Included revision rounds<input name="allowance" type="number" required min="0" max="999" defaultValue={item.allowance ?? 0} /></label>
        {item.id && <p>Editing a deliverable recalculates existing flags. Add a separate deliverable for amended terms.</p>}
      </> : <>
        <label>Request date<input type="date" name="date" required defaultValue={item.date} /></label>
        <label>Request<input name="request" maxLength={350} required defaultValue={item.request} placeholder="Move the main entrance" /></label>
        <label>Request reference<input name="source" maxLength={250} required defaultValue={item.source} placeholder="Client email or RFI number" /></label>
        <label>Contracted deliverable<select name="termId" required defaultValue={item.id ? item.termId ?? 'none' : ''}>
          <option value="" disabled>Select a deliverable</option>
          <option value="none">No matching deliverable</option>
          {terms.map(t=><option key={t.id} value={t.id}>{t.name} · {t.allowance} revisions</option>)}
        </select></label>
        <label>Revision round (0 for original)<input name="round" required type="number" min="0" max="999" defaultValue={item.round ?? 0} /></label>
        <label>Work performed<input name="work" maxLength={350} defaultValue={item.work} placeholder="Required for logged time" /></label>
        {['logged','invoiced','paid'].map(key=><label key={key}>{key[0].toUpperCase()+key.slice(1)} hours
          <input name={key} type="number" step="any" required min="0" max="10000" defaultValue={(item[key] ?? 0)/60} />
        </label>)}
        <label>Review decision<select name="decision" defaultValue={item.decision ?? 'Pending'}>
          {['Pending','Included','Additional','Waived'].map(d=><option key={d}>{d}</option>)}
        </select></label>
        <label>Decision reason<input name="reason" maxLength={250} defaultValue={item.reason} placeholder="Required for a decision" /></label>
        <p>Use decimal hours, rounded to the nearest minute. Log only this entry’s time. Update the same entry when invoiced or paid.</p>
      </>}
      <div className="scope-actions">
        <Button type="submit">{contract ? 'Save deliverable' : 'Save request'}</Button>
        <Button type="button" variant="secondary" onClick={cancel}>Cancel</Button>
      </div>
    </fieldset>
  </form>
}

export function ScopeReview({projectId,name}) {
  const [data,setData] = useState(null)
  const [open,setOpen] = useState(false)
  const [editor,setEditor] = useState(null)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [filter,setFilter] = useState('All requests')
  const rows = data ? reviewScope(data) : []
  const visible = rows.filter(filters[filter])
  const total = key => duration(rows.reduce((sum,r)=>sum+r[key],0))

  async function sync(body) {
    setBusy(true)
    setError('')
    try {
      setData((await scopeRegister(projectId,body)).data)
      setOpen(true)
      setEditor(null)
      setFilter('All requests')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  function edit(kind,item={}) {
    setError('')
    setEditor({kind,item})
  }

  function submit(event) {
    event.preventDefault()
    const {kind,item} = editor
    const value = Object.fromEntries([...new FormData(event.currentTarget)].map(([k,v])=>[k,v.trim()]))
    value.id = item.id ?? crypto.randomUUID()
    if (!value.source) return setError('Enter an evidence reference.')
    if (kind === 'terms') {
      if (!value.name || data.terms.some(t=>t.id!==value.id && t.name.toLowerCase()===value.name.toLowerCase()))
        return setError('Give this deliverable a unique name.')
      value.allowance = Number(value.allowance)
    } else {
      if (!value.request) return setError('Describe the request.')
      if (value.termId === 'none') value.termId = null
      value.round = Number(value.round)
      for (const k of ['logged','invoiced','paid']) value[k] = Math.round(Number(value[k])*60)
      if (value.paid>value.invoiced || value.invoiced>value.logged)
        return setError('Paid hours cannot exceed invoiced hours. Invoiced hours cannot exceed logged hours.')
      if (value.logged && !value.work) return setError('Describe the recorded work.')
      if (value.decision!=='Pending' && !value.reason) return setError('Add a reason for this decision.')
    }
    const items = item.id ? data[kind].map(i=>i.id===item.id ? value : i) : [value,...data[kind]]
    sync({...data,[kind]:items})
  }

  function remove(kind,item) {
    if (window.confirm('Remove this record from the register? This cannot be undone.'))
      sync({...data,[kind]:data[kind].filter(i=>i.id!==item.id)})
  }

  return <section className="project-intelligence-section scope-review" aria-label="Scope and billing review">
    <div className="project-intelligence-title">
      <div className="project-intelligence-icon"><ClipboardList /></div>
      <div><h2>Scope and billing review</h2>
        <p>Compare requests with agreed revisions and track unbilled work and outstanding invoices in hours.</p>
      </div>
    </div>
    {!editor && <div className="scope-actions">
      <Button disabled={busy} onClick={()=>open ? setOpen(false) : sync()}>{busy ? 'Working…' : open ? 'Close register' : 'Open scope register'}</Button>
      {open && <>
        <Button disabled={busy || data.terms.length>=100} variant="secondary" onClick={()=>edit('terms')}>Add deliverable</Button>
        <Button disabled={busy || !data.terms.length || rows.length>=500} variant="secondary" onClick={()=>edit('entries')}>Log request</Button>
      </>}
    </div>}
    {editor && <Editor editor={editor} terms={data.terms} busy={busy} submit={submit} cancel={()=>{setEditor(null);setError('')}} />}
    {error && <p role="alert">{error}</p>}
    {open && !editor && <>
      {!data.terms.length && <p>Start with the signed agreement. Add one deliverable and revision allowance per scope item, then log requests against them.</p>}
      {data.terms.length>0 && <>
        <details>
          <summary>Contracted deliverables ({data.terms.length}/100)</summary>
          {data.terms.map(t=><article key={t.id}>
            <strong>{t.name} · {t.allowance} revisions</strong><p>{t.source}</p>
            <div className="scope-actions">
              <Button disabled={busy} variant="secondary" onClick={()=>edit('terms',t)}>Edit deliverable</Button>
              {data.terms.length>1 && !rows.some(r=>r.termId===t.id) && <Button disabled={busy} variant="secondary" onClick={()=>remove('terms',t)}>Remove</Button>}
            </div>
          </article>)}
        </details>
        <div className="scope-metrics">
          <span>Potential extras<strong>{rows.filter(r=>r.candidate).length}</strong></span>
          <span>All logged<strong>{total('logged')}</strong></span>
          <span>All unbilled<strong>{total('unbilled')}</strong></span>
          <span>Invoiced and unpaid<strong>{total('outstanding')}</strong></span>
        </div>
        <p>Potential extras include pending requests outside recorded terms and work marked Additional. Verify references and payments before billing. Totals cover all {rows.length} entries (limit 500).</p>
        <div className="scope-actions">
          <select aria-label="Scope filter" value={filter} onChange={e=>setFilter(e.target.value)}>
            {Object.keys(filters).map(f=><option key={f}>{f}</option>)}
          </select>
          <Button variant="secondary" disabled={!visible.length} onClick={()=>download(scopeReport(name,data.version,visible))}>Export review ({visible.length})</Button>
        </div>
        {!visible.length && <p>{rows.length ? 'No requests match this filter.' : 'Log a request to compare it with the agreement.'}</p>}
        <div className="scope-list">
          {visible.map(r=><article key={r.id}>
            <strong>{r.request} · {r.date}</strong>
            <p>{r.source} · {r.term ? r.term.name+' · '+r.term.source : 'Unlisted deliverable'}</p>
            <p className={r.candidate?'scope-flag':''}>{r.flag || 'Round '+r.round+' within allowance'} · {r.decision} {r.reason}</p>
            <p>{r.work} · {duration(r.logged)} logged · {duration(r.unbilled)} unbilled · {duration(r.outstanding)} invoiced and unpaid</p>
            <div className="scope-actions">
              <Button disabled={busy} variant="secondary" onClick={()=>edit('entries',data.entries.find(e=>e.id===r.id))}>Review or edit</Button>
              <Button disabled={busy} variant="secondary" onClick={()=>remove('entries',r)}>Remove request</Button>
            </div>
          </article>)}
        </div>
      </>}
    </>}
  </section>
}
