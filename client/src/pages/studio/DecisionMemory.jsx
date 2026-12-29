import { useState } from 'react'
import { decisionPage, decisionsForRoom, evidenceLink } from '../../../../shared/plan-decisions.mjs'

export function DecisionApproval({ pending, busy, regression, onApprove, onCancel }) {
  const [error, setError] = useState('')
  function approve(event) {
    event.preventDefault()
    if (busy || regression) return
    const form = new FormData(event.currentTarget)
    const rationale = form.get('rationale').trim()
    const evidence = form.get('evidence').trim()
    if (evidence && !evidenceLink(evidence)) {
      setError('Use an HTTPS evidence link without embedded credentials.')
      return
    }
    setError('')
    onApprove({ rationale: rationale || undefined, evidence: evidence || undefined })
  }
  return (
    <form className="decision-approval" onSubmit={approve}>
      <details>
        <summary>Record why · optional</summary>
        <label>
          Decision rationale
          <textarea name="rationale" rows={2} maxLength={600} disabled={busy}
            placeholder="For example, keep space for the client’s six-seat table." />
        </label>
        <label>
          Evidence link
          <input type="url" name="evidence" maxLength={1000} disabled={busy}
            placeholder="https://…  Drawing, brief or meeting notes" />
        </label>
        <p className="hint">Saved with this revision. Avoid private access tokens in links.</p>
      </details>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy || regression}>
          {pending.rule ? 'Confirm check change' : 'Apply revision'}
        </button>
        <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

export default function DecisionMemory({ result, selected, earlierDecisions, openRevision, activePlanId, disabled }) {
  const [page, setPage] = useState(() => decisionPage(result))
  const [all, setAll] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const room = result.plan.rooms.find(r => r.id === selected)
  const entries = decisionsForRoom(page.entries, all ? null : room?.id)
  async function more() {
    setLoading(true)
    setError('')
    try {
      const next = await earlierDecisions(page.older)
      setPage({ entries: [...page.entries, ...next.entries], older: next.older })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }
  return (
    <details className="decision-memory">
      <summary>Decision history · {room && !all ? room.name : 'All rooms'} ({entries.length})</summary>
      {room && (
        <label>
          <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> Show all rooms
        </label>
      )}
      {!entries.length && <p>No recorded decisions here. Use “Record why” when applying a change.</p>}
      <ol aria-label="Approved decisions">
        {entries.map(entry => {
          const link = evidenceLink(entry.evidence)
          const affected = !all && entry.rooms.find(r => r.id === room?.id)
          return (
            <li key={entry.revisionId}>
              <strong>{entry.decision}</strong>
              <div>{entry.allRooms ? 'All rooms' : entry.rooms.map(r => r.name).join(' · ')}</div>
              {affected && affected.before !== affected.after && (
                <small>{affected.name} · {affected.before.toFixed(2)} → {affected.after.toFixed(2)} m²</small>
              )}
              <p>{entry.rationale || 'No rationale recorded.'}</p>
              <small>
                {entry.actor ? 'Approved by ' + entry.actor.name : 'Applied locally · identity unverified'}
                {' · '}<time dateTime={entry.approvedAt}>{new Date(entry.approvedAt).toLocaleString()}</time>
              </small>
              <div className="decision-links">
                {entry.revisionId === activePlanId ? (
                  <span>Current revision · {entry.revisionId.slice(0, 8)}</span>
                ) : (
                  <button disabled={disabled} onClick={() => openRevision(entry.revisionId)}>
                    Open revision {entry.revisionId.slice(0, 8)}
                  </button>
                )}
                {link && <a href={link} target="_blank" rel="noopener noreferrer">Evidence · {new URL(link).hostname} ↗</a>}
              </div>
            </li>
          )
        })}
      </ol>
      {error && <p role="alert">{error}</p>}
      {page.older && (
        <button disabled={loading || disabled} onClick={more}>
          {loading ? 'Loading…' : 'Load earlier decisions'}
        </button>
      )}
    </details>
  )
}
