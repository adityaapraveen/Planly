import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  Download,
  WandSparkles,
  Layers3,
  Plus,
  ShieldCheck,
  History,
  Blend,
  ChevronDown,
  ArrowLeft,
} from 'lucide-react'
import { Button } from '../components/ui/Button'
import { apiFetch } from '../services/api'
import { useAuth } from '../hooks/useAuth'
import {
  buildFloorPlan,
  parsePlanPrompt,
  floorPlanDxf,
  selectPlanFloor,
  floorPlanSvg,
  floorPlanScheduleCsv,
} from '../../../shared/floor-plan.mjs'
import { planQualityReport, roomScheduleCsv } from '../../../shared/plan-quality.mjs'
import { recordDecision, decisionPage, conceptExport } from '../../../shared/plan-decisions.mjs'
import Workbench from './studio/Workbench'
import './PlanStudio.css'

const hostedPreview = import.meta.env.VITE_BACKEND_AVAILABLE === 'false'
const starter = 'A two-bedroom home with 1 bathroom on a 12 x 15 m plot.'
const examples = [
  'A single-floor 2 bedroom house with 1 bathroom on a 30 x 40 ft plot.',
  'A single-floor 3 bedroom house with 2 bathrooms, an office, utility and parking on an 18 x 24 m plot.',
  'A 2 floor house with 4 bedrooms, 3 bathrooms, a study and parking on an 18 x 24 m plot.',
]

function download(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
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
    if (
      plan &&
      (!Array.isArray(plan.rooms) ||
        !Array.isArray(plan.lines) ||
        !Array.isArray(plan.labels) ||
        !Array.isArray(plan.floors) ||
        !plan.bounds)
    )
      return null
    return draft
  } catch {
    return null
  }
}

export function PlanStudio({ demo = false }) {
  const { isAuthenticated, user } = useAuth()
  const { state } = useLocation()
  const navigate = useNavigate()
  const draftKey = `planly:plan-studio:v1:${demo ? 'demo' : user?.id || 'guest'}`
  const [saved] = useState(() => restoreDraft(draftKey))
  const [demoBrief, setDemoBrief] = useState(() => {
    if (demo || !state?.fromDemo) return ''
    const brief = restoreDraft('planly:plan-studio:v1:demo')?.prompt
    return typeof brief === 'string' ? brief.slice(0, 2000) : ''
  })
  useEffect(() => {
    // Consume the sign-in handoff once so refresh keeps subsequent mode changes.
    if (!demo && state?.studio) navigate('/plan-studio', { replace: true, state: null })
  }, [demo, navigate, state])
  const [pending, setPending] = useState(null)
  const [workspace, setWorkspace] = useState(0)
  const [past, setPast] = useState([])
  const [future, setFuture] = useState([])
  const [solid, setSolid] = useState(saved?.solid ?? false)
  const serverMode = demo && import.meta.env.VITE_VERCEL_HOSTED === 'true'
  const [prompt, setPrompt] = useState(saved?.prompt ?? (demoBrief || starter))
  const [mode, setMode] = useState(() => {
    if (serverMode && saved?.mode === 'server') return 'server'
    if (hostedPreview) return 'local'
    if (!demo && state?.studio) return 'ai'
    if (saved?.mode === 'local' || saved?.mode === 'ai') return saved.mode
    return demo ? 'local' : 'ai'
  })
  const [result, setResult] = useState(
    () =>
      saved?.result ??
      (demo && !saved
        ? { plan: buildFloorPlan(parsePlanPrompt(starter)), mode: 'Interactive sample', sample: true }
        : null),
  )
  const [history, setHistory] = useState(() =>
    Array.isArray(saved?.history)
      ? saved.history.filter(
          (entry) =>
            entry?.id && entry.result?.plan?.floors && entry.result.plan.rooms && entry.result.plan.bounds,
        )
      : saved?.result
        ? [
            {
              id: 'saved-draft',
              prompt: saved.submitted,
              mode: String(saved.result.mode).startsWith('AI') ? 'ai' : 'local',
              result: saved.result,
              createdAt: null,
            },
          ]
        : [],
  )
  const [activePlanId, setActivePlanId] = useState(
    saved?.activePlanId ?? (saved?.result && !saved.history ? 'saved-draft' : null),
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState(saved?.selected ?? null)
  const [submitted, setSubmitted] = useState(saved?.submitted ?? (demo && !saved ? starter : ''))
  const [floorId, setFloorId] = useState(
    saved?.result?.plan?.floors.some((floor) => floor.id === saved.floorId) ? saved.floorId : 'all',
  )
  const [dxfVersion, setDxfVersion] = useState(saved?.dxfVersion === 'R12' ? 'R12' : 'R2000')
  const [exportUnits, setExportUnits] = useState(saved?.exportUnits === 'm' ? 'm' : 'mm')
  const [storageError, setStorageError] = useState('')
  const [accountPlans, setAccountPlans] = useState([])
  const [nextCursor, setNextCursor] = useState(null)
  const [accountError, setAccountError] = useState('')
  const [accountBusy, setAccountBusy] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const activeJob = accountPlans.find((item) => ['PENDING', 'PROCESSING'].includes(item.status))
  useEffect(() => {
    if (demo || !isAuthenticated) return
    let stopped = false
    let firstLoad = true
    const load = async () => {
      try {
        const response = await apiFetch('/api/plans')
        if (!stopped) {
          setAccountPlans((previous) => [
            ...response.data.records,
            ...previous.filter((record) => !response.data.records.some((item) => item.id === record.id)),
          ])
          if (firstLoad) {
            setNextCursor(response.data.nextCursor)
            firstLoad = false
          }
          setAccountError('')
        }
      } catch {
        if (!stopped)
          setAccountError(
            'Account history could not load. Your browser drafts are still available. Retry or check the server connection.',
          )
      }
    }
    void load()
    const interval = setInterval(() => {
      void load()
    }, 15000)
    return () => {
      stopped = true
      clearInterval(interval)
    }
  }, [demo, isAuthenticated])
  const loadOlderPlans = async () => {
    setAccountBusy(true)
    try {
      const response = await apiFetch(`/api/plans?cursor=${nextCursor}`)
      setAccountPlans((previous) => [
        ...previous,
        ...response.data.records.filter((record) => !previous.some((item) => item.id === record.id)),
      ])
      setNextCursor(response.data.nextCursor)
    } catch (err) {
      setAccountError(err.message)
    } finally {
      setAccountBusy(false)
    }
  }
  const openAccountPlan = async (record, exportDxf = false) => {
    setAccountBusy(true)
    try {
      const response = await apiFetch(`/api/plans/${record.id}`)
      if (!response.data.record.result) throw new Error('This plan is not ready yet.')
      if (exportDxf)
        download(
          floorPlanDxf(response.data.record.result.plan, { version: 'R2000', units: 'mm' }),
          `planly-${record.id}.dxf`,
          'application/dxf',
        )
      else openGeneratedPlan({ ...response.data.record, result: response.data.record.result })
      setAccountError('')
    } catch (err) {
      setAccountError(err.message)
    } finally {
      setAccountBusy(false)
    }
  }
  const toggleStar = async (record) => {
    try {
      await apiFetch(`/api/plans/${record.id}`, { method: 'PATCH', body: { starred: !record.starred } })
      setAccountPlans((previous) =>
        previous.map((item) => (item.id === record.id ? { ...item, starred: !item.starred } : item)),
      )
    } catch (err) {
      setAccountError(err.message)
    }
  }
  useEffect(() => {
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          version: 1,
          solid,
          prompt,
          mode,
          result,
          history,
          activePlanId,
          selected,
          submitted,
          floorId,
          dxfVersion,
          exportUnits,
        }),
      )
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Reflect the external browser-storage write outcome.
      setStorageError('')
    } catch {
      setStorageError('Browser storage is unavailable or full. Download your plan before leaving this page.')
    }
  }, [
    draftKey,
    solid,
    prompt,
    mode,
    result,
    history,
    activePlanId,
    selected,
    submitted,
    floorId,
    dxfVersion,
    exportUnits,
  ])
  const resetRevisions = () => {
    setWorkspace((previous) => previous + 1)
    setPast([])
    setFuture([])
    setPending(null)
    requestAnimationFrame(() => document.querySelector('.studio-header')?.scrollIntoView({ block: 'start' }))
  }
  const clearPlan = () => {
    resetRevisions()
    setResult(null)
    setSubmitted('')
    setSelected(null)
    setFloorId('all')
    setError('')
    setActivePlanId(null)
    setPrompt(starter)
    setMode(demo ? 'local' : 'ai')
    setDxfVersion('R2000')
    setExportUnits('mm')
  }
  const openGeneratedPlan = (entry) => {
    resetRevisions()
    setResult(entry.result)
    setPrompt(entry.prompt)
    setSubmitted(entry.prompt)
    setMode(
      serverMode && entry.mode === 'server'
        ? 'server'
        : !hostedPreview && entry.mode === 'ai'
          ? 'ai'
          : 'local',
    )
    setSelected(entry.result.focus ?? null)
    setFloorId('all')
    setActivePlanId(entry.id)
    setError('')
  }
  const generate = async (event) => {
    event.preventDefault()
    if (demo && mode === 'ai') {
      navigate('/plan-studio', { state: { studio: true, fromDemo: true } })
      return
    }
    setBusy(true)
    setError('')
    try {
      if (mode === 'ai' && !isAuthenticated)
        throw new Error('Sign in to the workspace to use the configured AI provider.')
      let data, accountRecord
      if (mode === 'ai') {
        const response = await apiFetch('/api/plans/generate', { method: 'POST', body: { prompt } })
        accountRecord = response.data.job
        const updateJob = (record) =>
          setAccountPlans((previous) => [record, ...previous.filter((item) => item.id !== record.id)])
        updateJob(accountRecord)
        while (['PENDING', 'PROCESSING'].includes(accountRecord.status)) {
          await new Promise((resolve) => setTimeout(resolve, 2000))
          if (!mounted.current) return
          accountRecord = (await apiFetch(`/api/plans/${accountRecord.id}`)).data.record
          updateJob(accountRecord)
        }
        if (accountRecord.status !== 'COMPLETED')
          throw new Error(accountRecord.error || 'AI generation failed.')
        data = accountRecord.result
      } else if (mode === 'server' && serverMode) {
        data = (await apiFetch('/api/studio/preview', { method: 'POST', body: { prompt } })).data
      } else {
        const localPlan = buildFloorPlan(parsePlanPrompt(prompt))
        data = { plan: localPlan, quality: planQualityReport(localPlan), mode: 'Local constrained template' }
        if (isAuthenticated && !demo) {
          try {
            accountRecord = (await apiFetch('/api/plans/local', { method: 'POST', body: { prompt } })).data
              .record
          } catch {
            setAccountError('Plan generated but account saving failed. This result is saved in your browser.')
          }
        }
      }
      resetRevisions()
      setResult(data)
      setSubmitted(prompt)
      setSelected(null)
      setFloorId('all')
      if (accountRecord) {
        setAccountError('')
        setAccountPlans((previous) => [
          accountRecord,
          ...previous.filter((item) => item.id !== accountRecord.id),
        ])
        setActivePlanId(accountRecord.id)
      } else {
        const entry = {
          id: crypto.randomUUID(),
          prompt,
          mode,
          result: data,
          createdAt: new Date().toISOString(),
        }
        setHistory((previous) => [entry, ...previous])
        setActivePlanId(entry.id)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  const blocked = busy || !!pending || accountBusy
  const snapshot = { result, activePlanId }
  const inAccount = !demo && isAuthenticated && activePlanId && !history.some((h) => h.id === activePlanId)
  const translate = async (edit, selection) => {
    setAccountBusy(true)
    try {
      const reply = await apiFetch('/api/plans/' + activePlanId + '/interpret', {
        method: 'POST',
        body: { edit, selection },
      })
      return reply.data.edit
    } finally {
      setAccountBusy(false)
    }
  }
  const openRevision = (id) => {
    const local = history.find(entry => entry.id === id)
    if (local) openGeneratedPlan(local)
    else if (!demo && isAuthenticated && /^[a-f0-9-]{36}$/i.test(id)) openAccountPlan({ id })
    else setError('That revision is unavailable on this device.')
  }
  const earlierDecisions = async (id) => {
    const local = history.find(entry => entry.id === id)
    if (local) return decisionPage(local.result)
    if (!demo && isAuthenticated && /^[a-f0-9-]{36}$/i.test(id)) {
      const response = await apiFetch('/api/plans/' + id)
      return decisionPage(response.data.record.result)
    }
    throw new Error('Earlier decisions are unavailable on this device.')
  }
  const saveRevision = async (revision, note) => {
    setBusy(true)
    try {
      const { edit, selection, scope, conversation, rule } = revision
      const instruction = conversation.at(-1)?.instruction
      let record
      if (inAccount) {
        try {
          record = (
            await apiFetch('/api/plans/' + activePlanId + '/revisions', {
              method: 'POST',
              body: rule ? { rule, note } : { edit, selection, scope, instruction, note },
            })
          ).data.record
          setAccountPlans((prev) => [record, ...prev.filter((r) => r.id !== record.id)])
        } catch (e) {
          if (e.status && e.status < 500) {
            setPending({ ...revision, error: e.message })
            return
          }
          setAccountError('Account unavailable. Revision saved in this browser.')
        }
      }
      if (!record) {
        const id = crypto.randomUUID()
        const createdAt = new Date().toISOString()
        record = {
          id, prompt: submitted, mode: 'local', createdAt,
          result: recordDecision(result, revision, {
            id, parentId: activePlanId, approvedAt: createdAt, actor: null, note, rule,
          }),
        }
        setHistory((prev) => [record, ...prev])
      }
      setPast((prev) => [...prev.slice(-29), snapshot])
      setFuture([])
      setResult(record.result)
      setSelected(record.result.focus ?? null)
      const target = record.result.plan.rooms.find(room => room.id === record.result.focus)
      if (floorId !== 'all' && target && target.floorId !== floorId) setFloorId(target.floorId)
      setActivePlanId(record.id)
      setPending(null)
      setError('')
    } finally {
      setBusy(false)
    }
  }
  const previewHistory = async (direction) => {
    let item = (direction < 0 ? past : future).at(-1)
    if (!item && direction < 0 && result.parentId) {
      const parent = history.find((record) => record.id === result.parentId)
      if (parent) item = { result: parent.result, activePlanId: parent.id }
      else if (!demo && isAuthenticated && /^[a-f0-9-]{36}$/i.test(result.parentId)) {
        setAccountBusy(true)
        try {
          const { data } = await apiFetch('/api/plans/' + result.parentId)
          item = { result: data.record.result, activePlanId: data.record.id }
        } finally {
          setAccountBusy(false)
        }
      }
    }
    if (!item?.result?.plan) throw new Error('No saved revision available in that direction.')
    setPending({ direction, item, plan: item.result.plan, scope: floorId, selection: selected })
    setFloorId('all')
    setSelected(item.result.focus ?? null)
  }
  const travel = (direction, restored) => {
    const back = direction < 0,
      stack = back ? past : future
    const item = restored ?? stack.at(-1)
    if (!item) return
    setPast(back ? past.slice(0, -1) : [...past, snapshot])
    setFuture(back ? [...future, snapshot] : future.slice(0, -1))
    setResult(item.result)
    setActivePlanId(item.activePlanId)
    setPending(null)
    setFloorId('all')
    setSelected(item.result.focus ?? null)
    setError('')
  }
  const plan = result?.plan && selectPlanFloor(result.plan, floorId)
  const exportCad = () =>
    download(
      floorPlanDxf(plan, { version: dxfVersion, units: exportUnits }),
      'planly-' + floorId + '-' + dxfVersion + '-' + exportUnits + '.dxf',
      'application/dxf',
    )
  return (
    <div className={'plan-studio ' + (demo ? 'plan-demo ' : '') + (solid ? 'opaque' : '')}>
      <header className="studio-header glass">
        <div className="brand-title">
          <Link to={demo ? '/' : '/dashboard'} aria-label="Back to Planly">
            <ArrowLeft />
          </Link>
          <span className="studio-logo">
            <Layers3 />
          </span>
          <h1>Plan Studio</h1>
        </div>
        <div className="actions">
          <button
            aria-label="Reduce transparency"
            title="Reduce transparency"
            aria-pressed={solid}
            onClick={() => setSolid(!solid)}
          >
            <Blend />
          </button>
          <button disabled={blocked} onClick={clearPlan}>
            <Plus />
            New
          </button>
          <button className="primary" disabled={!plan || blocked} onClick={exportCad}>
            <Download />
            DXF
          </button>
        </div>
      </header>
      {plan && (
        <nav className="studio-jumps glass" aria-label="Studio shortcuts">
          <a href="#plan-prompt">Design brief</a>
          <a href="#inspect-plan">Inspector</a>
          <a
            href="#generated"
            onClick={() => {
              document.getElementById('generated').open = true
            }}
          >
            History
          </a>
        </nav>
      )}
      <div className="studio-grid">
        <aside className="plan-controls glass">
          <form onSubmit={generate}>
            <div className="section-head">
              <h2>Design brief</h2>
              <span className="local-dot">
                {mode === 'ai' ? 'AI layout' : mode === 'server' ? 'Server' : 'Local'}
              </span>
            </div>
            <textarea
              aria-label="Describe your home"
              id="plan-prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              maxLength={2000}
              rows={4}
              required
              disabled={blocked}
            />
            <p className="hint">Include plot size in ft or m, bedroom and bathroom counts, and 1–3 floors.</p>
            {saved?.prompt && demoBrief && demoBrief !== prompt && (
              <button
                type="button"
                disabled={blocked}
                onClick={() => {
                  setPrompt(demoBrief)
                  setDemoBrief('')
                }}
              >
                Use brief from demo
              </button>
            )}
            {(!hostedPreview || serverMode) && (
              <select
                id="plan-mode"
                aria-label="Generation mode"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
                disabled={blocked}
              >
                <option value="local">Local layout</option>
                {serverMode && <option value="server">Server layout · Vercel</option>}
                {!hostedPreview && <option value="ai">AI layout · validated</option>}
              </select>
            )}
            {mode === 'server' && (
              <p className="hint">
                Send this brief to Planly’s server for the same rule-based layout. History stays on this
                device.
              </p>
            )}
            {mode === 'ai' && (
              <p className="hint">
                {demo
                  ? 'Continue in your workspace to review the brief before generating.'
                  : 'The AI provider receives your brief. Planly checks up to three layout attempts.'}
              </p>
            )}
            <button
              type="submit"
              className="primary wide"
              disabled={blocked || (mode === 'ai' && !demo && !!activeJob)}
            >
              <WandSparkles />
              {demo && mode === 'ai'
                ? isAuthenticated
                  ? 'Continue in AI Studio'
                  : 'Sign in for AI'
                : busy
                  ? 'Working…'
                  : 'Generate plan'}
            </button>
            {activeJob && (
              <p className="hint" role="status">
                {activeJob.status === 'PENDING' ? 'AI plan queued.' : 'Generating and checking your layout.'}{' '}
                You can leave and reopen it under Generated plans.
              </p>
            )}
            {plan && submitted !== prompt && (
              <p className="hint">The brief changed. Generate to replace the current plan.</p>
            )}
            {storageError && <p role="alert">{storageError}</p>}
            {error && <p role="alert">{error}</p>}
          </form>
          <div className="caption">Quick briefs</div>
          <div className="samples">
            {examples.map((example, i) => (
              <button disabled={blocked} key={example} onClick={() => setPrompt(example)}>
                <span>{['Compact home', 'Garden house', 'Family home'][i]}</span>
                <small>
                  {['2 beds · 30 × 40 ft', 'Office + car · 18 × 24 m', '2 floors · 18 × 24 m'][i]}
                </small>
              </button>
            ))}
          </div>
          <details id="generated" className="plan-history" aria-label="Generated plans">
            <summary>
              <History /> Generated plans ({history.length + accountPlans.length})
            </summary>
            <p className="plan-muted">
              {!demo && isAuthenticated
                ? 'New plans are saved to your account. Previous browser-only plans remain below.'
                : 'Reopen a previous result or download its DXF. Stored in this browser.'}
            </p>
            {accountError && (
              <p className="plan-error" role="alert">
                {accountError}
              </p>
            )}
            {accountPlans.length > 0 && (
              <ol className="plan-history-list">
                {accountPlans.map((record) => (
                  <li
                    key={record.id}
                    className={activePlanId === record.id ? 'plan-history-card active' : 'plan-history-card'}
                  >
                    <div className="plan-history-meta">
                      <strong>{record.title}</strong>
                      <span>
                        {record.mode === 'revision' ? 'Revision' : record.mode === 'ai' ? 'AI' : 'Local'} ·{' '}
                        {record.status.toLowerCase()} · {new Date(record.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {record.error && <p className="plan-error">{record.error}</p>}
                    <div className="plan-history-actions">
                      <Button
                        variant="secondary"
                        disabled={blocked || accountBusy || record.status !== 'COMPLETED'}
                        onClick={() => openAccountPlan(record)}
                      >
                        View plan
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={accountBusy || record.status !== 'COMPLETED'}
                        onClick={() => openAccountPlan(record, true)}
                      >
                        DXF
                      </Button>
                      <Button
                        variant="ghost"
                        aria-pressed={record.starred}
                        onClick={() => toggleStar(record)}
                      >
                        {record.starred ? '★ Saved' : '☆ Save favourite'}
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {nextCursor && (
              <Button variant="ghost" disabled={accountBusy} onClick={loadOlderPlans}>
                Load older plans
              </Button>
            )}
            {!history.length ? (
              <p className="plan-muted">
                {accountPlans.length
                  ? 'No browser-only plans.'
                  : 'No generated plans yet. Successful generations will appear here.'}
              </p>
            ) : (
              <ol className="plan-history-list">
                {history.map((entry, index) => (
                  <li
                    key={entry.id}
                    className={activePlanId === entry.id ? 'plan-history-card active' : 'plan-history-card'}
                  >
                    <div className="plan-history-meta">
                      <strong>
                        {entry.result.edit ||
                          (entry.mode === 'ai'
                            ? 'AI plan'
                            : entry.mode === 'server'
                              ? 'Server plan'
                              : 'Local plan')}
                        {activePlanId === entry.id ? ' · Open' : ''}
                      </strong>
                      <span>
                        {entry.createdAt
                          ? new Date(entry.createdAt).toLocaleString()
                          : 'Previously saved draft'}
                      </span>
                    </div>
                    <p className="plan-history-prompt">{entry.prompt}</p>
                    <p className="plan-muted">
                      {entry.result.plan.floors.length} floor(s) · {entry.result.plan.rooms.length} room zones
                      {entry.result.model ? ` · ${entry.result.model}` : ''}
                    </p>
                    <div className="plan-history-actions">
                      <Button
                        variant="secondary"
                        disabled={blocked}
                        aria-label={`View generated plan ${history.length - index}`}
                        onClick={() => openGeneratedPlan(entry)}
                      >
                        View plan
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label={`Download DXF for generated plan ${history.length - index}`}
                        onClick={() =>
                          download(
                            floorPlanDxf(entry.result.plan, { version: 'R2000', units: 'mm' }),
                            `planly-${entry.id}-R2000-mm.dxf`,
                            'application/dxf',
                          )
                        }
                      >
                        <Download size={14} />
                        DXF
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </details>

          {plan && (
            <>
              <details>
                <summary>
                  <Download /> Export options <ChevronDown />
                </summary>
                <p className="hint">
                  DXF, SVG and CSV use the displayed floors. JSON includes the entire model.
                </p>
                <select
                  aria-label="DXF version"
                  value={dxfVersion}
                  onChange={(e) => setDxfVersion(e.target.value)}
                >
                  <option value="R2000">R2000 · explicit units</option>
                  <option value="R12">R12 · legacy</option>
                </select>
                <select
                  aria-label="Export units"
                  value={exportUnits}
                  onChange={(e) => setExportUnits(e.target.value)}
                >
                  <option value="mm">Millimetres</option>
                  <option value="m">Metres</option>
                </select>
                <div className="export-links">
                  <button disabled={blocked} onClick={exportCad}>
                    DXF drawing
                  </button>
                  <button
                    disabled={blocked}
                    onClick={() => download(floorPlanSvg(plan), 'planly-concept.svg', 'image/svg+xml')}
                  >
                    SVG drawing
                  </button>
                  <button
                    disabled={blocked}
                    onClick={() =>
                      download(
                        JSON.stringify(conceptExport(result, submitted), null, 2),
                        'planly-concept.json',
                        'application/json',
                      )
                    }
                  >
                    Planly JSON
                  </button>
                  <button
                    disabled={blocked}
                    onClick={() =>
                      download(floorPlanScheduleCsv(plan), 'planly-door-schedule.csv', 'text/csv')
                    }
                  >
                    Door schedule CSV
                  </button>
                  <button
                    disabled={blocked}
                    onClick={() => download(roomScheduleCsv(plan), 'planly-room-schedule.csv', 'text/csv')}
                  >
                    Room schedule CSV
                  </button>
                </div>
                <p className="hint">
                  Open in LibreCAD or AutoCAD and zoom to extents. Match drawing units on import. DXF contains
                  editable 2D linework.
                </p>
              </details>
              <details>
                <summary>
                  <ShieldCheck /> Geometry & assumptions
                </summary>
                <p>
                  {result.mode} {result.model}{' '}
                  {result.layoutValidation && ' · ' + result.layoutValidation.attempts + ' proposals'}
                </p>
                <ul>
                  {[...plan.checks, ...plan.assumptions].map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </details>
            </>
          )}
          <p className="hint">
            New clears the draft and keeps history.{' '}
            {demo ? 'Saved on this device.' : 'Workspace plans sync to your account.'}
          </p>
        </aside>
        {result ? (
          <Workbench
            key={workspace}
            earlierDecisions={earlierDecisions}
            openRevision={openRevision}
            activePlanId={activePlanId}
            result={result}
            floorId={floorId}
            setFloorId={setFloorId}
            selected={selected}
            setSelected={setSelected}
            busy={busy || accountBusy}
            onSave={saveRevision}
            past={past}
            future={future}
            travel={travel}
            previewHistory={previewHistory}
            history={history}
            download={download}
            sample={result.sample}
            pending={pending}
            setPending={setPending}
            translate={inAccount ? translate : null}
          />
        ) : (
          <section className="empty-studio glass">
            <Layers3 />
            <h2>Start with your plot</h2>
            <p>Generate a home from the brief or reopen a saved drawing.</p>
            <button
              className="primary"
              onClick={() => {
                setResult({
                  plan: buildFloorPlan(parsePlanPrompt(starter)),
                  mode: 'Interactive sample',
                  sample: true,
                })
                setSubmitted(starter)
                setPrompt(starter)
                setMode('local')
              }}
              disabled={busy}
            >
              Explore a sample
            </button>
          </section>
        )}
      </div>
      <footer>
        Residential concepts · dimensions in metres · professional review required before construction
      </footer>
    </div>
  )
}
