import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { HardHat } from 'lucide-react'
import { contractorReview } from '../../services/project.service'
import { FirmKnowledge } from './FirmKnowledge'
import { Button } from '../ui/Button'
import './ContractorSimulator.css'

const labels = { ANSWERED:'Likely answered', MISSING:'Missing from excerpts', CONFLICTING:'Conflict', AMBIGUOUS:'Ambiguous' }
const sourceName = c => c.kind === 'Requirement'
  ? [c.title, 'v' + c.version, c.citation].join(' · ')
  : [c.drawingName, c.sheet, 'Page ' + c.pageNumber, c.kind].filter(Boolean).join(' · ')

function downloadDrafts(items, drafts) {
  const text = items.map((item,i) => [
    'RFI draft ' + (i+1) + ' · ' + labels[item.status], drafts[i].trim(), item.reason,
    ...item.citations.map(c => sourceName(c) + ' — “' + c.quote + '”')
  ].join('\n')).join('\n\n')
  const file = new Blob(['For human review only\n\n',text], {type:'text/plain;charset=utf-8'})
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = 'planly-rfi-drafts.txt'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url),1000)
}

function Report({review, saving, drafts, setDrafts, onSave, dirty}) {
  const {items,mode,coverage,discarded,requirements = []} = review.report
  const open = items.filter(item => item.status !== 'ANSWERED')
  const answered = items.filter(item => item.status === 'ANSWERED')
  const incomplete = drafts.some(text => !text.trim())
  return (
    <div className="rfi-report">
      <p>{new Date(review.createdAt).toLocaleString()} · {open.length} drafts · {answered.length} likely answered</p>
      <p>Evidence from {coverage.reviewed} of {coverage.total} current completed pages
        {coverage.truncated && ' · Excerpts shortened'}. Check full drawings and OCR before relying on any answer.</p>
      {mode === 'CHECKS_ONLY' && <p role="alert">No usable AI response. Only text checks for conflicting door widths and unresolved firm references are available.</p>}
      {requirements.length > 0 && <details>
        <summary>Firm references · {requirements.filter(r => r.cited).length} of {requirements.length} cited</summary>
        {requirements.map(r => <p key={r.entryId}>{r.title} · v{r.version} · {r.citation} · {r.cited ? 'Cited' : 'Unverified'}</p>)}
        <p>Downloads include cited firm excerpts. Review them before sharing.</p>
      </details>}
      {discarded > 0 && <p>{discarded} unsupported or malformed suggestions excluded.</p>}
      {!items.length && <p>No supported questions found. This does not establish drawing completeness.</p>}
      {[...open,...answered].map((item,i) => (
        <article className="rfi-card" key={i}>
          <strong>{labels[item.status]}{item.method === 'PLACEHOLDER' && ' · Text match'}</strong>
          {item.status === 'ANSWERED' ? <h4>{item.question}</h4> : (
            <label>RFI draft {i+1}
              <textarea rows={3} maxLength={1200} disabled={saving} value={drafts[i]}
                onChange={e => setDrafts(drafts.map((draft,index) => index === i ? e.target.value : draft))} />
            </label>
          )}
          <p>{item.reason}</p>
          {item.citations.map((c,index) => c.kind === 'Requirement' ? (
            <div key={index}><strong>Firm requirement</strong> · {sourceName(c)}<q>{c.quote}</q></div>
          ) : (
            <Link key={index} to={'/drawings/' + c.drawingId + '/report?page=' + c.pageNumber}
              target="_blank" rel="noopener noreferrer">
              {sourceName(c)} ↗<q>{c.quote}</q>
            </Link>
          ))}
        </article>
      ))}
      {open.length > 0 && (
        <div className="rfi-actions">
          <Button disabled={saving || !dirty || incomplete} onClick={onSave}>Save drafts</Button>
          {dirty && <Button variant="secondary" disabled={saving} onClick={() => setDrafts(null)}>Discard edits</Button>}
          <Button variant="secondary" disabled={incomplete} onClick={() => downloadDrafts(open,drafts)}>Download drafts</Button>
          <span role="status">{incomplete ? 'Each draft needs a question.' : dirty ? 'Unsaved changes' : 'Saved to project'}</span>
        </div>
      )}
    </div>
  )
}

export function ContractorSimulator({projectId,ready}) {
  const [review,setReview] = useState(null)
  const [edits,setEdits] = useState(null)
  const [busy,setBusy] = useState('GET')
  const [message,setMessage] = useState('')
  useEffect(() => {
    let active = true
    contractorReview(projectId).then(({data}) => {
      if (!active) return
      setReview(data.review)
      if (data.stale) setMessage('Drawing evidence changed. Run a fresh review.')
    }).catch(err => { if (active) setMessage(err.message) })
      .finally(() => { if (active) setBusy('') })
    return () => { active = false }
  }, [projectId])

  async function submit(method) {
    setBusy(method)
    setMessage('')
    try {
      const body = method === 'PATCH' ? {id:review.id, version:review.report.version, drafts:edits} : {}
      const {data} = await contractorReview(projectId,method,body)
      setReview(data.review)
      setEdits(null)
    } catch (err) {
      setMessage(err.message)
    } finally { setBusy('') }
  }

  return (
    <section className="project-intelligence-section contractor" aria-label="AI contractor simulator">
      <div className="project-intelligence-title">
        <div className="project-intelligence-icon"><HardHat /></div>
        <div><h2>AI contractor simulator</h2>
          <p>Find likely contractor questions before issue. AI reviews excerpts from up to 24 pages of completed drawings. Each run uses one project question. Nothing is sent to contractors.</p>
        </div>
      </div>
      <FirmKnowledge projectId={projectId} disabled={!!busy || !!edits} onChange={() => {
        setReview(null)
        setMessage('Project requirements changed. Run a fresh review.')
      }} />
      <div className="rfi-actions">
        <Button disabled={!ready || !!busy || !!edits} onClick={() => submit('POST')}>
          {busy === 'POST' ? 'Reviewing drawings…' : review ? 'Run new review' : 'Simulate contractor review'}
        </Button>
        {!ready && <span>Complete a drawing analysis to start.</span>}
        {review && <span>Download edited drafts before replacing this review.</span>}
      </div>
      {message && <p role="alert">{message}</p>}
      {review && <Report review={review} saving={!!busy} dirty={!!edits}
        drafts={edits ?? review.report.drafts ?? review.report.items.filter(i => i.status !== 'ANSWERED').map(i => i.question)}
        setDrafts={setEdits} onSave={() => submit('PATCH')} />}
    </section>
  )
}
