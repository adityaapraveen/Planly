import { useState } from 'react'
import { changeRule, ruleLabel } from '../../../../shared/plan-checks.mjs'

export default function DesignChecks({ result, checks, pending, disabled, preview }) {
  const [roomId, setRoomId] = useState('')
  const [kind, setKind] = useState('min')
  const [area, setArea] = useState('')
  const [error, setError] = useState('')
  const submit = (action) => {
    try {
      const revision = changeRule(result, action)
      setError('')
      preview(revision, action)
    } catch (err) {
      setError(err.message)
    }
  }
  const editing = checks.some(({ rule }) => rule.kind === kind && (rule.roomId ?? '') === roomId)
  return (
    <section className="design-checks" aria-label="Design checks">
      {!pending && (
        <details>
          <summary>Design checks · {checks.length} saved</summary>
          <p>Set a clear area or keep a room in place. Total area includes rooms on all floors and excludes corridors. These are your design targets, not code checks.</p>
          <form onSubmit={(event) => {
            event.preventDefault()
            submit({ kind, ...(roomId && { roomId }), ...(kind !== 'position' && { value: Number(area) }) })
          }}>
            <select aria-label="Check target" value={roomId} onChange={(e) => {
              setRoomId(e.target.value)
              if (!e.target.value && kind === 'position') setKind('min')
            }}>
              <option value="">All rooms combined</option>
              {result.plan.rooms.map(room => (
                <option value={room.id} key={room.id}>
                  {room.name} · {result.plan.floors.find(f => f.id === room.floorId)?.name} · {room.area.toFixed(2)} m²
                </option>
              ))}
            </select>
            <select aria-label="Check type" value={kind} onChange={e => setKind(e.target.value)}>
              <option value="min">Minimum area</option>
              <option value="max">Maximum area</option>
              {roomId && <option value="position">Fixed footprint</option>}
            </select>
            {kind !== 'position' && (
              <input aria-label="Area in square metres" type="number" placeholder="m²" min="0.01" max="100000"
                step="0.01" required value={area} onChange={e => setArea(e.target.value)} />
            )}
            <button disabled={disabled || (editing && kind === 'position')} className="soft">
              {editing ? 'Preview update' : 'Preview check'}
            </button>
          </form>
          {error && <p role="alert">{error}</p>}
        </details>
      )}
      {checks.map(({ rule, status, actual, gap, prior, blocked }) => (
        <div className="check-row" key={rule.kind + (rule.roomId ?? '')}>
          <div>
            <strong>{ruleLabel(rule)}</strong>
            <div>
              <b data-status={status}>{status}</b> · {prior.actual !== actual && prior.actual + ' → '}{actual}
              {gap > 0 && rule.kind !== 'position' && ' · ' + gap.toFixed(2) + ' m² ' + (rule.kind === 'min' ? 'short' : 'over')}
              {pending && blocked && ' · Resolve before applying'}
            </div>
          </div>
          {!pending && (
            <button disabled={disabled} aria-label={'Remove ' + ruleLabel(rule)} onClick={() =>
              submit({ kind: rule.kind, ...(rule.roomId && { roomId: rule.roomId }), remove: true })
            }>Remove</button>
          )}
        </div>
      ))}
    </section>
  )
}
