import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, WandSparkles } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { apiFetch } from '../services/api'
import { useAuth } from '../hooks/useAuth'
import { buildFloorPlan, parsePlanPrompt, floorPlanDxf, selectPlanFloor, floorPlanSvg, floorPlanScheduleCsv } from '../../../shared/floor-plan.mjs'
import { planQualityReport, roomScheduleCsv } from '../../../shared/plan-quality.mjs'
import './PlanStudio.css'

const examples = ['A single-floor 2 bedroom house with 1 bathroom on a 30 x 40 ft plot.',
  'A single-floor 3 bedroom house with 2 bathrooms, an office, utility and parking on an 18 x 24 m plot.',
  'A 2 floor house with 4 bedrooms, 3 bathrooms, a study and parking on an 18 x 24 m plot.']

function download(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function restoreDraft(key) {
  try {
    const draft = JSON.parse(localStorage.getItem(key))
    if (draft?.version !== 1) return null
    const plan = draft.result?.plan
    if (plan && (!Array.isArray(plan.rooms) || !Array.isArray(plan.lines) || !Array.isArray(plan.labels) || !Array.isArray(plan.floors) || !plan.bounds)) return null
    return draft
  } catch { return null }
}

export function PlanStudio({ demo = false }) {
  const { isAuthenticated, user } = useAuth()
  const draftKey = `planly:plan-studio:v1:${demo ? 'demo' : user?.id || 'guest'}`
  const [saved] = useState(() => restoreDraft(draftKey))
  const [prompt, setPrompt] = useState(saved?.prompt ?? examples[0])
  const [mode, setMode] = useState(saved?.mode === 'local' || saved?.mode === 'ai' ? saved.mode : demo ? 'local' : 'ai')
  const [result, setResult] = useState(saved?.result ?? null)
  const [history, setHistory] = useState(() => Array.isArray(saved?.history)
    ? saved.history.filter(entry => entry?.id && entry.result?.plan?.floors && entry.result.plan.rooms && entry.result.plan.bounds)
    : saved?.result ? [{ id: 'saved-draft', prompt: saved.submitted, mode: String(saved.result.mode).startsWith('AI') ? 'ai' : 'local', result: saved.result, createdAt: null }] : [])
  const [activePlanId, setActivePlanId] = useState(saved?.activePlanId ?? (saved?.result && !saved.history ? 'saved-draft' : null))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState(saved?.selected ?? null)
  const [submitted, setSubmitted] = useState(saved?.submitted ?? '')
  const [floorId, setFloorId] = useState(saved?.result?.plan?.floors.some(floor => floor.id === saved.floorId) ? saved.floorId : 'all')
  const [dxfVersion, setDxfVersion] = useState(saved?.dxfVersion === 'R12' ? 'R12' : 'R2000')
  const [exportUnits, setExportUnits] = useState(saved?.exportUnits === 'm' ? 'm' : 'mm')
  const [storageError, setStorageError] = useState('')
  const [accountPlans, setAccountPlans] = useState([])
  const [nextCursor, setNextCursor] = useState(null)
  const [accountError, setAccountError] = useState('')
  const [accountBusy, setAccountBusy] = useState(false)
  useEffect(() => {
    if (demo || !isAuthenticated) return
    let stopped = false
    let firstLoad = true
    const load = async () => {
      try {
        const response = await apiFetch('/api/plans')
        if (!stopped) {
          setAccountPlans(previous => [...response.data.records, ...previous.filter(record => !response.data.records.some(item => item.id === record.id))])
          if (firstLoad) { setNextCursor(response.data.nextCursor); firstLoad = false }
          setAccountError('')
        }
      } catch { if (!stopped) setAccountError('Account history could not load. Your browser drafts are still available. Retry or check the server connection.') }
    }
    void load()
    const interval = setInterval(() => { void load() }, 15000)
    return () => { stopped = true; clearInterval(interval) }
  }, [demo, isAuthenticated])
  const loadOlderPlans = async () => {
    setAccountBusy(true)
    try {
      const response = await apiFetch(`/api/plans?cursor=${nextCursor}`)
      setAccountPlans(previous => [...previous, ...response.data.records.filter(record => !previous.some(item => item.id === record.id))])
      setNextCursor(response.data.nextCursor)
    } catch (err) { setAccountError(err.message) } finally { setAccountBusy(false) }
  }
  const openAccountPlan = async (record, exportDxf = false) => {
    setAccountBusy(true)
    try {
      const response = await apiFetch(`/api/plans/${record.id}`)
      if (!response.data.record.result) throw new Error('This plan is not ready yet.')
      if (exportDxf) download(floorPlanDxf(response.data.record.result.plan, { version: 'R2000', units: 'mm' }), `planly-${record.id}.dxf`, 'application/dxf')
      else openGeneratedPlan({ ...response.data.record, result: response.data.record.result })
      setAccountError('')
    } catch (err) { setAccountError(err.message) } finally { setAccountBusy(false) }
  }
  const toggleStar = async record => {
    try {
      await apiFetch(`/api/plans/${record.id}`, { method: 'PATCH', body: { starred: !record.starred } })
      setAccountPlans(previous => previous.map(item => item.id === record.id ? { ...item, starred: !item.starred } : item))
    } catch (err) { setAccountError(err.message) }
  }
  useEffect(() => {
    try {
      localStorage.setItem(draftKey, JSON.stringify({ version: 1, prompt, mode, result, history, activePlanId, selected, submitted, floorId, dxfVersion, exportUnits }))
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Reflect the external browser-storage write outcome.
      setStorageError('')
    } catch {
      setStorageError('Browser storage is unavailable or full. Download your plan before leaving this page.')
    }
  }, [draftKey, prompt, mode, result, history, activePlanId, selected, submitted, floorId, dxfVersion, exportUnits])
  const clearPlan = () => {
    setResult(null); setSubmitted(''); setSelected(null); setFloorId('all'); setError('')
    setActivePlanId(null)
    setPrompt(examples[0]); setMode(demo ? 'local' : 'ai'); setDxfVersion('R2000'); setExportUnits('mm')
  }
  const openGeneratedPlan = entry => {
    setResult(entry.result); setPrompt(entry.prompt); setSubmitted(entry.prompt)
    setMode(entry.mode === 'ai' ? 'ai' : 'local'); setSelected(null); setFloorId('all')
    setActivePlanId(entry.id); setError('')
  }
  const generate = async event => {
    event.preventDefault(); setBusy(true); setError('')
    try {
      if (mode === 'ai' && !isAuthenticated) throw new Error('Sign in to the workspace to use the configured AI provider.')
      let data, accountRecord
      if (mode === 'ai') {
        const response = await apiFetch('/api/plans/generate', { method: 'POST', body: { prompt } })
        accountRecord = response.data.job
        setAccountPlans(previous => [accountRecord, ...previous])
        while (['PENDING', 'PROCESSING'].includes(accountRecord.status)) {
          await new Promise(resolve => setTimeout(resolve, 2000))
          accountRecord = (await apiFetch(`/api/plans/${accountRecord.id}`)).data.record
        }
        if (accountRecord.status !== 'COMPLETED') throw new Error(accountRecord.error || 'AI generation failed.')
        data = accountRecord.result
      } else {
        const localPlan = buildFloorPlan(parsePlanPrompt(prompt))
        data = { plan: localPlan, quality: planQualityReport(localPlan), mode: 'Local constrained template' }
        if (isAuthenticated && !demo) {
          try { accountRecord = (await apiFetch('/api/plans/local', { method: 'POST', body: { prompt } })).data.record }
          catch { setAccountError('Plan generated but account saving failed. This result is saved in your browser.') }
        }
      }
      setResult(data); setSubmitted(prompt); setSelected(null); setFloorId('all')
      if (accountRecord) {
        setAccountError('')
        setAccountPlans(previous => [accountRecord, ...previous.filter(item => item.id !== accountRecord.id)])
        setActivePlanId(accountRecord.id)
      } else {
        const entry = { id: crypto.randomUUID(), prompt, mode, result: data, createdAt: new Date().toISOString() }
        setHistory(previous => [entry, ...previous]); setActivePlanId(entry.id)
      }
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const fullPlan = result?.plan
  const plan = fullPlan ? selectPlanFloor(fullPlan, floorId) : null
  const currentRoom = plan?.rooms.find(room => room.id === selected)
  const stale = Boolean(plan && submitted !== prompt)
  const quality = plan ? planQualityReport(plan) : null
  return <div className={`plan-studio ${demo ? 'plan-demo' : ''}`}>
    <header className="plan-heading"><div><p className="plan-eyebrow">PLANLY / CONCEPT LAB</p>
      <h1>Prompt to floor plan</h1><p>Create a schematic layout, inspect the assumptions, and open an editable drawing in LibreCAD.</p></div>
      {demo && <Link to="/login">Open workspace</Link>}</header>
    <p className="plan-notice">Concept demo · rectangular homes with 1–3 floors · professional review required before use.</p>
    <div className="plan-studio-grid">
      <section className="plan-controls"><form onSubmit={generate}>
        <label htmlFor="plan-prompt">Describe your home</label>
        <textarea id="plan-prompt" value={prompt} onChange={event => setPrompt(event.target.value)} maxLength={2000} rows={6} required disabled={busy} />
        <p className="plan-muted">Include plot size, ft or m, total bedrooms/bathrooms, and floor count. Add study, utility or parking. Preview geometry uses metres.</p>
        <label htmlFor="plan-mode">Generation mode</label>
        <select id="plan-mode" value={mode} onChange={event => setMode(event.target.value)} disabled={busy}>
          <option value="local">Local demo — no AI request</option>
          <option value="ai">AI layout — validated geometry</option>
        </select>
        {mode === 'ai' && <p className="plan-muted">AI proposes room order, sides, depths and corridor position. Geometry checks reject invalid proposals; up to two correction attempts are allowed. Your prompt is sent to the backend-configured provider.{!isAuthenticated && <> <Link to="/login">Sign in</Link>, then open <Link to="/plan-studio">Plan Studio</Link> to generate with AI.</>}</p>}
        <p className="plan-muted">{mode === 'ai' ? 'AI layouts retain a rectangular envelope and full-depth corridor. Allow time for interpretation, design and corrections.' : 'Local mode uses the fixed corridor template.'} Stairs and furniture are schematic.</p>
        <Button type="submit" fullWidth disabled={busy}><WandSparkles size={16} />{busy ? 'Generating…' : 'Generate concept'}</Button>
        <Button type="button" variant="ghost" fullWidth disabled={busy} onClick={clearPlan}>Clear plan / start new</Button>
        <p className="plan-muted">Your draft stays in this browser. Workspace generations are also saved to your account. Clear starts a new draft; previous results stay in Generated plans.</p>
        {storageError && <p className="plan-error" role="alert">{storageError}</p>}
        {error && <p className="plan-error" role="alert">{error}</p>}
      </form>
      <section className="plan-history" aria-label="Generated plans">
        <h2>Generated plans <span>({history.length + accountPlans.length})</span></h2>
        <p className="plan-muted">{!demo && isAuthenticated ? 'New plans are saved to your account. Previous browser-only plans remain below.' : 'Reopen a previous result or download its DXF. Stored in this browser.'}</p>
        {accountError && <p className="plan-error" role="alert">{accountError}</p>}
        {accountPlans.length > 0 && <ol className="plan-history-list">{accountPlans.map(record => <li key={record.id} className={activePlanId === record.id ? 'plan-history-card active' : 'plan-history-card'}>
          <div className="plan-history-meta"><strong>{record.title}</strong><span>{record.mode === 'ai' ? 'AI' : 'Local'} · {record.status.toLowerCase()} · {new Date(record.createdAt).toLocaleString()}</span></div>
          {record.error && <p className="plan-error">{record.error}</p>}
          <div className="plan-history-actions"><Button variant="secondary" disabled={busy || accountBusy || record.status !== 'COMPLETED'} onClick={() => openAccountPlan(record)}>View plan</Button><Button variant="ghost" disabled={accountBusy || record.status !== 'COMPLETED'} onClick={() => openAccountPlan(record, true)}>DXF</Button><Button variant="ghost" aria-pressed={record.starred} onClick={() => toggleStar(record)}>{record.starred ? '★ Saved' : '☆ Save favourite'}</Button></div>
        </li>)}</ol>}
        {nextCursor && <Button variant="ghost" disabled={accountBusy} onClick={loadOlderPlans}>Load older plans</Button>}
        {!history.length ? <p className="plan-muted">{accountPlans.length ? 'No browser-only plans.' : 'No generated plans yet. Successful generations will appear here.'}</p> : <ol className="plan-history-list">{history.map((entry, index) => <li key={entry.id} className={activePlanId === entry.id ? 'plan-history-card active' : 'plan-history-card'}>
          <div className="plan-history-meta"><strong>{entry.mode === 'ai' ? 'AI plan' : 'Local plan'}{activePlanId === entry.id ? ' · Open' : ''}</strong><span>{entry.createdAt ? new Date(entry.createdAt).toLocaleString() : 'Previously saved draft'}</span></div>
          <p className="plan-history-prompt">{entry.prompt}</p>
          <p className="plan-muted">{entry.result.plan.floors.length} floor(s) · {entry.result.plan.rooms.length} room zones{entry.result.model ? ` · ${entry.result.model}` : ''}</p>
          <div className="plan-history-actions"><Button variant="secondary" disabled={busy} aria-label={`View generated plan ${history.length - index}`} onClick={() => openGeneratedPlan(entry)}>View plan</Button>
            <Button variant="ghost" aria-label={`Download DXF for generated plan ${history.length - index}`} onClick={() => download(floorPlanDxf(entry.result.plan, { version: 'R2000', units: 'mm' }), `planly-${entry.id}-R2000-mm.dxf`, 'application/dxf')}><Download size={14} />DXF</Button></div>
        </li>)}</ol>}
      </section>
      <h2>Try a prompt</h2>{examples.map((example, index) => <button disabled={busy} className="plan-example" key={example} onClick={() => setPrompt(example)}>{['Compact two-bedroom', 'Home with office + parking', 'Two-floor family home'][index]}<span>{example}</span></button>)}
      <details><summary>CAD compatibility and import</summary><ol><li>Select R2000 DXF + millimetres for explicit unit metadata, or R12 for older readers.</li><li>Open the DXF in LibreCAD or AutoCAD. Use Auto Zoom / Zoom Extents.</li><li>Choose the same units as the export. A 0.9 m door is 900 drawing units in the mm file.</li><li>Revit / Archicad import this as 2D linework, not native BIM walls. Other applications require their own import verification.</li></ol><p>DXF support is not a guarantee of every application/version. DWG, RVT and IFC export are not included.</p><a href="https://librecad.org/" target="_blank" rel="noreferrer">Get free LibreCAD</a></details>
      </section>
      <section className="plan-output" aria-live="polite">
        {!plan ? <div className="plan-start"><h2>Your editable concept starts here</h2><p>Choose a sample or describe a plot. The generator checks fit and creates room zones, door openings, windows and labels.</p></div> : <>
          <div className="plan-output-heading"><div><h2>Concept floor plan</h2><p>{result.mode}{result.model ? ` · ${result.model}` : ''}</p></div>
            <Button variant="secondary" onClick={() => download(floorPlanDxf(plan, { version: dxfVersion, units: exportUnits }), `planly-${floorId}-${dxfVersion}-${exportUnits}.dxf`, 'application/dxf')}><Download size={16} />DXF</Button></div>
          {result.layoutValidation && <p className="plan-notice">AI geometry validation passed · {result.layoutValidation.attempts} proposal attempt(s){result.layoutValidation.corrected ? ' · corrected after validation feedback' : ''}. Checked topology: full-depth corridor. Architectural compliance is not certified.</p>}
          <div className="plan-export-options"><label>View / export floor<select value={floorId} onChange={event => { setFloorId(event.target.value); setSelected(null) }}><option value="all">All floors side by side</option>{fullPlan.floors.map(floor => <option key={floor.id} value={floor.id}>{floor.name}</option>)}</select></label>
            <label>DXF version<select value={dxfVersion} onChange={event => setDxfVersion(event.target.value)}><option value="R2000">R2000 — explicit units</option><option value="R12">R12 — legacy exchange</option></select></label>
            <label>Export units<select value={exportUnits} onChange={event => setExportUnits(event.target.value)}><option value="mm">Millimetres</option><option value="m">Metres</option></select></label></div>
          {stale && <p className="plan-notice">The prompt changed. This preview and its exports still represent your last generated plan. Generate again to apply your changes.</p>}
          <details className="plan-quality"><summary>Room quality review · {quality.warningCount} review note(s) · {quality.totalRoomArea} m² room area</summary><p className="plan-muted">Product concept targets, not code compliance. Room totals exclude corridor and site.</p><ul>{quality.rooms.filter(room => room.warnings.length).map(room => <li key={room.id}><strong>{room.name} ({room.floorId}) · {room.area} m² · {room.clearWidth} × {room.clearDepth} m clear</strong><ul>{room.warnings.map(note => <li key={note}>{note}</li>)}</ul></li>)}</ul><p className="plan-muted">{quality.limitations.join(' ')}</p></details>
          <svg className="plan-preview" viewBox={`${plan.bounds.x} 0 ${plan.bounds.width} ${plan.bounds.height}`} role="img" aria-label="Schematic floor plans in metres, front entrance at the bottom">
            <g transform={`translate(0 ${plan.bounds.y + plan.bounds.height}) scale(1 -1)`}>
              {plan.rooms.map(room => <rect key={room.id} className={selected === room.id ? 'plan-room selected' : 'plan-room'} x={room.x} y={room.y} width={room.width} height={room.height} onClick={() => setSelected(room.id)} />)}
              {plan.lines.map((line, index) => <line key={index} className={`plan-line layer-${line.layer.toLowerCase()}`} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} />)}
            </g>
            {plan.labels.map((label, index) => <text key={index} x={label.x} y={plan.bounds.y + plan.bounds.height - label.y} fontSize={label.height}>{label.text}</text>)}
          </svg>
          <p className="plan-muted">{currentRoom ? `${currentRoom.name}: ${currentRoom.width.toFixed(2)} × ${currentRoom.height.toFixed(2)} m · ${currentRoom.area.toFixed(1)} m² schematic area` : 'Select a room below to inspect its schematic dimensions.'}</p>
          <div className="plan-room-list">{plan.rooms.map(room => <button key={room.id} aria-pressed={selected === room.id} onClick={() => setSelected(room.id)}>{room.name}<span>{room.area.toFixed(1)} m²</span></button>)}</div>
          <div className="plan-facts"><section><h3>Geometry checks</h3><ul>{plan.checks.map(check => <li key={check}>{check}</li>)}</ul></section>
            <section><h3>Assumptions and limits</h3><ul>{plan.assumptions.map((note, index) => <li key={index}>{note}</li>)}</ul></section></div>
          <Button variant="ghost" onClick={() => download(JSON.stringify({ ...result, prompt: submitted }, null, 2), 'planly-concept.json', 'application/json')}>Download geometry + assumptions</Button>
          <Button variant="ghost" onClick={() => download(floorPlanSvg(plan), 'planly-concept.svg', 'image/svg+xml')}>SVG drawing</Button>
          <Button variant="ghost" onClick={() => download(floorPlanScheduleCsv(plan), 'planly-door-schedule.csv', 'text/csv')}>Door schedule CSV</Button>
          <Button variant="ghost" onClick={() => download(roomScheduleCsv(plan), 'planly-room-schedule.csv', 'text/csv')}>Room schedule CSV</Button>
        </>}
      </section>
    </div>
  </div>
}
