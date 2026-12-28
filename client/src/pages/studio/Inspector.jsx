import { useState } from 'react'
import {
  ArrowUpRight,
  CircleCheck,
  LockKeyhole,
  LockKeyholeOpen,
  FileUp,
  SlidersHorizontal,
  FileDiff,
  PanelTop,
  X,
} from 'lucide-react'
import { readReference, compareReference } from '../../../../shared/coordination.mjs'
import { floorPlanScheduleCsv } from '../../../../shared/floor-plan.mjs'
import { validateLayout } from '../../../../shared/plan-edit.mjs'

const tabs = [
  ['Rooms', PanelTop],
  ['Review', SlidersHorizontal],
  ['Compare', FileDiff],
]
export default function Inspector({
  plan,
  fullPlan,
  quality,
  selected,
  setSelected,
  request,
  disabled,
  download,
  revisions,
}) {
  const [tab, setTab] = useState('Rooms')
  const [reference, setReference] = useState(null)
  const [error, setError] = useState('')
  const structure = validateLayout(plan)
  const report = reference && compareReference(fullPlan, reference)
  const room = plan.rooms.find((r) => r.id === selected)
  const pick = (id) => setSelected(id === selected ? null : id)
  function load(name, text) {
    try {
      setReference(readReference(name, text))
      setError('')
    } catch (e) {
      setError(e.message)
      setReference(null)
    }
  }
  async function importFile(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 2000000) {
      setError('Choose a reference under 2 MB.')
      setReference(null)
      return
    }
    try {
      load(file.name, await file.text())
    } catch {
      setError('Unable to read this file.')
      setReference(null)
    }
  }
  const csv = floorPlanScheduleCsv(fullPlan)
  return (
    <aside id="inspect-plan" className="inspector glass">
      <div className="segments">
        {tabs.map(([name, Icon]) => (
          <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
            <Icon />
            {name}
            {name === 'Review' && quality.warningCount > 0 && <b>{quality.warningCount}</b>}
          </button>
        ))}
      </div>
      {tab === 'Rooms' && (
        <>
          <div className="section-head">
            <h2>Room schedule</h2>
            <span>{plan.rooms.length} zones</span>
          </div>
          <p className="hint">Select a room to inspect it. Lock it to keep its position and dimensions.</p>
          {room && (
            <div className="selected-room">
              <strong>{room.name}</strong>
              <p>
                {(room.width - 0.15).toFixed(2)} × {(room.height - 0.15).toFixed(2)} m clear
              </p>
              <p>{room.height.toFixed(2)} m gross depth</p>
              {room.name !== 'Stairs' && (
                <button
                  disabled={disabled}
                  onClick={() =>
                    request(
                      (room.locked ? 'Unlock ' : 'Lock ') + plan.doors.find((d) => d.roomId === room.id).id,
                    )
                  }
                >
                  {room.locked ? <LockKeyholeOpen /> : <LockKeyhole />}
                  {room.locked ? 'Unlock' : 'Lock'} room
                </button>
              )}
            </div>
          )}
          <div className="studio-scroll">
            {plan.floors.map((f) => (
              <div key={f.id}>
                <div className="caption">{f.name}</div>
                {plan.rooms
                  .filter((r) => r.floorId === f.id)
                  .map((r) => (
                    <button
                      className="room-row"
                      key={r.id}
                      aria-pressed={r.id === selected}
                      onClick={() => pick(r.id)}
                    >
                      <span className="tag">{plan.doors.find((d) => d.roomId === r.id)?.id}</span>
                      {r.name} {(r.locked || r.name === 'Stairs') && <LockKeyhole />}
                      <span>{r.area.toFixed(1)} m²</span>
                    </button>
                  ))}
              </div>
            ))}
          </div>
        </>
      )}
      {tab === 'Review' && (
        <>
          <div className="section-head">
            <h2>Design review</h2>
            <span>{quality.warningCount} notes</span>
          </div>
          <p className="hint">
            Concept targets only. Verify local requirements and clearances with your architect.
          </p>
          {structure.length ? (
            <p role="alert">{structure.join(' ')}</p>
          ) : (
            <p className="passed">
              <CircleCheck />
              Room bounds and depths checked
            </p>
          )}
          <button className="soft wide" disabled={disabled} onClick={() => request('Balance rooms')}>
            Preview rebalance <ArrowUpRight />
          </button>
          <div className="studio-scroll">
            {!quality.warningCount && <p>No warnings from the current checks.</p>}
            {quality.rooms
              .filter((r) => r.warnings.length)
              .map((r) => (
                <button
                  className="issue"
                  key={r.id}
                  aria-pressed={selected === r.id}
                  onClick={() => pick(r.id)}
                >
                  <strong>
                    {r.name} · {r.area} m²
                  </strong>
                  {r.warnings.map((w) => (
                    <span key={w}>{w}</span>
                  ))}
                </button>
              ))}
            <p className="hint">{quality.limitations.join(' ')}</p>
          </div>
        </>
      )}
      {tab === 'Compare' && (
        <>
          <div className="section-head">
            <h2>Compare drawings</h2>
          </div>
          <p className="hint">
            Checks the entire plan by door ID. Use a matching set of floors. Files stay in this browser.
          </p>
          <label className="file-drop">
            <FileUp /> Choose reference
            <input type="file" accept=".csv,.json,.dxf" onChange={importFile} />
          </label>
          <p className="hint">
            Door CSV · floor, room and width
            <br />
            Planly JSON · also position and size
            <br />
            ASCII DXF · D01/E01 text tags only
          </p>
          <button className="soft wide" onClick={() => download(csv, 'doors.csv', 'text/csv')}>
            Download CSV template
          </button>
          <button
            className="soft wide"
            onClick={() =>
              load('Sample discrepancy.csv', csv.replace('"0.9"', '"0.8"').replace('"D01"', '"D99"'))
            }
          >
            Try a sample conflict
          </button>
          {!!revisions.length && (
            <select
              aria-label="Compare saved version"
              value=""
              onChange={(e) => {
                const entry = revisions.find((r) => r.id === e.target.value)
                if (entry)
                  load(
                    (entry.result.edit || entry.prompt) + '.json',
                    JSON.stringify({ plan: entry.result.plan }),
                  )
              }}
            >
              <option value="">Compare browser history…</option>
              {revisions.map((r, i) => (
                <option key={r.id} value={r.id}>
                  {i + 1}. {r.result.edit || r.prompt}
                </option>
              ))}
            </select>
          )}
          {error && <p role="alert">{error}</p>}
          {report && (
            <div className="studio-scroll">
              <div className="section-head">
                <strong>{reference.filename}</strong>
                <button aria-label="Remove reference" onClick={() => setReference(null)}>
                  <X />
                </button>
              </div>
              <p>
                {report.matched} matched · {report.findings.length} differences
              </p>
              {report.findings.map((f, i) => (
                <button
                  className="issue"
                  key={i}
                  disabled={!plan.rooms.some((r) => r.id === f.roomId)}
                  onClick={() => pick(f.roomId)}
                >
                  <strong>
                    {f.id} · {f.issue}
                  </strong>
                  <span>Plan — {f.actual}</span>
                  <span>Reference — {f.expected}</span>
                  <small>
                    {f.source} {f.floorId}
                  </small>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </aside>
  )
}
