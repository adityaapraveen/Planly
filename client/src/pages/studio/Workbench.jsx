import { Component, lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  Box,
  DraftingCompass,
  LockKeyhole,
  RotateCcw,
  RotateCw,
  Sparkles,
  Minus,
  Plus,
} from 'lucide-react'
import { selectPlanFloor, drawPlan } from '../../../../shared/floor-plan.mjs'
import { planQualityReport } from '../../../../shared/plan-quality.mjs'
import { proposeRevision, historyDirection, checkInstruction } from '../../../../shared/plan-conversation.mjs'
import RevisionVerification from './RevisionVerification'
import DecisionMemory, { DecisionApproval } from './DecisionMemory'
import DesignImpact from './DesignImpact'
import { designImpact } from '../../../../shared/plan-impact.mjs'
import DesignChecks from './DesignChecks'
import { reviewChecks, parseCheck, changeRule } from '../../../../shared/plan-checks.mjs'
import Inspector from './Inspector'

const ModelView = lazy(() => import('./ModelView'))

// A renderer or chunk-load failure must leave the drawing, history and export usable.
class ModelBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="loading-model" role="alert">
        <p>The 3D viewer could not load. Your drawing is still available.</p>
        <button className="soft" onClick={this.props.onFallback}>
          Open 2D drawing
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}

function Drawing({ plan, selected, setSelected, changed, previous }) {
  const top = plan.bounds.y + plan.bounds.height
  const [zoom, setZoom] = useState(1)
  const viewport = useRef(null)
  const center = useRef([0.5, 0.5])
  function changeZoom(next) {
    const el = viewport.current
    center.current = [
      (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    ]
    setZoom(next)
  }
  useLayoutEffect(() => {
    const el = viewport.current
    el.scrollLeft = center.current[0] * el.scrollWidth - el.clientWidth / 2
    el.scrollTop = center.current[1] * el.scrollHeight - el.clientHeight / 2
  }, [zoom])
  return (
    <>
      <div className="drawing-scroll" ref={viewport}>
        <svg
          className="plan-preview"
          style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}
          viewBox={plan.bounds.x + ' 0 ' + plan.bounds.width + ' ' + plan.bounds.height}
          role="img"
          aria-label="Floor plan in metres, front entrance at the bottom"
        >
          <g transform={'translate(0 ' + top + ') scale(1 -1)'}>
            {plan.rooms.map((r) => (
              <rect
                key={r.id}
                className={
                  'plan-room ' + (r.id === selected ? 'selected' : changed?.includes(r.id) ? 'changed' : '')
                }
                x={r.x}
                y={r.y}
                width={r.width}
                height={r.height}
                onClick={() => setSelected(r.id)}
              />
            ))}
            {plan.lines.map((l, i) => (
              <line
                key={i}
                className={'plan-line layer-' + l.layer.toLowerCase()}
                x1={l.x1}
                y1={l.y1}
                x2={l.x2}
                y2={l.y2}
              />
            ))}
            {previous?.rooms.filter(room => changed?.includes(room.id)).map(room => (
              <rect key={room.id} className="prior-footprint" x={room.x} y={room.y}
                width={room.width} height={room.height} />
            ))}
          </g>
          {plan.labels
            .filter((l) => zoom > 2 || l.height >= 0.2)
            .map((l, i) => (
              <text key={i} x={l.x} y={top - l.y} fontSize={l.height}>
                {l.text}
              </text>
            ))}
          {zoom <= 2 &&
            plan.rooms.map((r) => (
              <text
                key={r.id}
                className="room-caption"
                x={r.x + r.width / 2}
                y={top - r.y - r.height / 2}
                textAnchor="middle"
                fontSize={Math.min(0.62, (r.width - 0.4) / (r.name.length * 0.6))}
              >
                {r.name}
              </text>
            ))}
        </svg>
      </div>
      <div className="model-tools glass">
        <button aria-label="Zoom out" disabled={zoom === 1} onClick={() => changeZoom(zoom - 1)}>
          <Minus />
        </button>
        <button aria-label="Fit drawing" onClick={() => setZoom(1)}>
          {zoom * 100}%
        </button>
        <button aria-label="Zoom in" disabled={zoom === 8} onClick={() => changeZoom(zoom + 1)}>
          <Plus />
        </button>
      </div>
    </>
  )
}

export default function Workbench({
  result,
  floorId,
  setFloorId,
  selected,
  setSelected,
  busy,
  onSave,
  activePlanId,
  earlierDecisions,
  openRevision,
  past,
  future,
  travel,
  previewHistory,
  download,
  history,
  sample,
  pending,
  setPending,
  translate,
}) {
  const [model, setModel] = useState(true)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [thinking, setThinking] = useState(false)
  const [ai, setAi] = useState(false)
  const full = useMemo(() => (result.plan.furniture ? result.plan : drawPlan(result.plan)), [result])
  const displayed = pending?.plan || full
  const plan = useMemo(() => selectPlanFloor(displayed, floorId), [displayed, floorId])
  const quality = planQualityReport(plan)
  const checkChange = pending?.rule || pending?.direction
  const checks = checkChange
    ? reviewChecks((pending.item?.result ?? pending).rules, displayed)
    : reviewChecks(result.rules, full, displayed)
  const regression = !checkChange && checks.some(check => check.blocked)
  const impact = useMemo(() => {
    if (!pending || pending.rule || pending.direction) return null
    return designImpact(full, pending.plan)
  }, [full, pending])
  const affected = useMemo(() => impact?.rooms.map(room => room.id), [impact])
  const disabled = busy || thinking || Boolean(pending)
  async function request(input, interpret = false) {
    if (disabled) return
    setError('')
    try {
      setThinking(true)
      const direction = historyDirection(input)
      if (direction) {
        await previewHistory(direction)
        return
      }
      const rule = parseCheck(input, full, selected)
      if (rule) {
        setPending({ ...changeRule(result, rule), rule, scope: floorId, selection: selected })
        return
      }
      checkInstruction(input, selected)
      const edit = interpret ? await translate(input, selected) : input
      const revision = proposeRevision({ ...result, plan: full }, {
        edit, instruction: input.trim(), selection: selected, scope: floorId,
      })
      setPending({ ...revision, edit, scope: floorId, selection: selected })
      if (floorId !== 'all' && revision.changes.some((id) => !plan.rooms.some((r) => r.id === id)))
        setFloorId('all')
      setSelected(revision.focus || revision.changes[0])
    } catch (e) {
      setError(
        e.message.includes('already matches') && input === 'Balance rooms'
          ? 'No improvement found within unlocked partitions. Try moving a room or changing the brief.'
          : e.message,
      )
    } finally {
      setThinking(false)
      requestAnimationFrame(() =>
        document.querySelector('.studio-desk .command')?.scrollIntoView({ block: 'nearest' }),
      )
    }
  }
  const focused = plan.rooms.find((r) => r.id === selected)
  const examples = ['Grow Living by 30 cm', 'Move Kitchen next to Dining', 'Lock Bedroom 1']
  return (
    <>
      <main className="studio-desk">
        <div className="studio-board glass">
          <div className="board-top">
            <select
              value={floorId}
              aria-label="View and export floor"
              onChange={(e) => {
                setFloorId(e.target.value)
                setSelected(null)
              }}
            >
              <option value="all">All floors</option>
              {full.floors.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <div className="segments">
              <button aria-pressed={!model} onClick={() => setModel(false)}>
                <DraftingCompass />
                2D
              </button>
              <button aria-pressed={model} onClick={() => setModel(true)}>
                <Box />
                3D
              </button>
            </div>
            <div className="undo-group">
              <button
                aria-label="Undo edit"
                title="Undo edit"
                disabled={disabled || !past.length}
                onClick={() => {
                  travel(-1)
                  setError('')
                }}
              >
                <RotateCcw />
              </button>
              <button
                aria-label="Redo edit"
                title="Redo edit"
                disabled={disabled || !future.length}
                onClick={() => {
                  travel(1)
                  setError('')
                }}
              >
                <RotateCw />
              </button>
            </div>
          </div>
          <div className="stage">
            <span className="stage-title">
              {pending
                ? 'Edit preview'
                : sample
                  ? 'Sample home'
                  : result.edit
                    ? 'Saved revision'
                    : result.model || 'Concept home'}
            </span>
            {model ? (
              <ModelBoundary onFallback={() => setModel(false)}>
                <Suspense fallback={<p className="loading-model">Preparing model…</p>}>
                  <ModelView plan={plan} selected={selected} onSelect={setSelected} affected={affected} />
                </Suspense>
              </ModelBoundary>
            ) : (
              <Drawing
                key={floorId}
                plan={plan}
                selected={selected}
                setSelected={setSelected}
                changed={affected}
                previous={impact ? selectPlanFloor(full, floorId) : null}
              />
            )}
          </div>
          <div className="board-foot">
            <span>
              <b>{quality.totalRoomArea} m²</b> clear zones
            </span>
            <span>
              <b>{plan.rooms.length}</b> zones
            </span>
            <span>
              <b>{plan.doors.length}</b> doors
            </span>
            <span className="mode-help">
              {model ? 'Drag to orbit · select a room' : 'Zoom to 300% for dimensions'}
            </span>
          </div>
        </div>
        <section className="command glass">
          <div className="section-head">
            <h2>
              <Sparkles /> Edit this plan
            </h2>
            {translate && (
              <label>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={ai}
                  onChange={(e) => setAi(e.target.checked)}
                />{' '}
                AI interpretation
              </label>
            )}
            {focused && (
              <span>
                {focused.locked && <LockKeyhole />}
                {focused.name}
              </span>
            )}
          </div>
          <DesignChecks
            result={result}
            checks={checks}
            pending={pending}
            disabled={disabled}
            preview={(revision, rule) => setPending({ ...revision, rule, scope: floorId, selection: selected })}
          />
          {!pending && <RevisionVerification key={'verification-' + activePlanId} revision={result} />}
          <DecisionMemory
            key={activePlanId}
            result={result}
            selected={selected}
            activePlanId={activePlanId}
            earlierDecisions={earlierDecisions}
            openRevision={openRevision}
            disabled={disabled}
          />
          {result.conversation?.length > 0 && (
            <details className="edit-thread">
              <summary>Recent conversation · {result.conversation.length} accepted</summary>
              <ol aria-label="Accepted edits, newest first">
                {[...result.conversation].reverse().map((turn, index) => (
                  <li key={result.conversation.length - index}>
                    <strong>{turn.instruction}</strong>
                    {turn.edit !== turn.instruction && <div>{turn.edit}</div>}
                    <span>{turn.target && turn.target + ' · '}{turn.affected} rooms affected · {turn.warnings} review notes</span>
                  </li>
                ))}
              </ol>
            </details>
          )}
          {pending?.direction ? (
            <div className="edit-preview">
              <strong>Restore {pending.direction < 0 ? 'previous' : 'next'} revision?</strong>
              <p>{pending.item.result.edit || 'Original concept'} · Your current version stays saved.</p>
              <div className="actions">
                <button className="primary" onClick={() => {
                  travel(pending.direction, pending.item)
                  setText('')
                }}>Restore revision</button>
                <button onClick={() => {
                  setSelected(pending.selection)
                  setFloorId(pending.scope)
                  setPending(null)
                }}>Cancel</button>
              </div>
            </div>
          ) : pending ? (
            <div className="edit-preview">
              <strong>Proposed · {pending.edit}</strong>
              <RevisionVerification revision={pending} preview />
              {pending.error && <p role="alert">{pending.error}</p>}
              {impact && (
                <DesignImpact
                  result={result}
                  pending={pending}
                  impact={impact}
                  regression={regression}
                  onPreview={(alternative) => {
                    setPending(alternative)
                    setSelected(alternative.focus)
                    setFloorId('all')
                  }}
                  onLocate={(room) => {
                    setFloorId(room.floorId)
                    setSelected(room.id)
                    setModel(false)
                    document.querySelector('.studio-board')?.scrollIntoView({ block: 'nearest' })
                  }}
                />
              )}
              <DecisionApproval
                key={pending.edit}
                pending={pending}
                busy={busy}
                regression={regression || pending.verification?.missed}
                onApprove={(note) => {
                  onSave(pending, note)
                  setText('')
                }}
                onCancel={() => {
                  setSelected(pending.selection)
                  setFloorId(pending.scope)
                  setPending(null)
                }}
              />
            </div>
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  request(text, ai)
                }}
              >
                <input
                  aria-label="Describe your edit"
                  disabled={disabled}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={focused ? 'Make it bigger by 20 cm…' : 'Try “Swap Kitchen and Dining”…'}
                  maxLength={500}
                  required
                />
                <button aria-label="Preview edit" className="primary" disabled={disabled || !text.trim()}>
                  <ArrowUp />
                </button>
              </form>
              {thinking && <p role="status">Interpreting your edit…</p>}
              {error && <p role="alert">{error}</p>}
              <div className="quick-edits">
                {examples.map((s) => (
                  <button
                    disabled={disabled}
                    key={s}
                    onClick={() => {
                      setText(s)
                      request(s)
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <details>
                <summary>Edit examples · {ai ? 'sent to your AI provider' : 'local commands'}</summary>
                <p>
                  Set targets with “Keep Dining at least 12 m²” or “Keep total area at most 150 m²”. Use names or tags. Try “Set Living to 4 m”, “Shrink D01 by 20 cm”, “Swap Kitchen with
                  Dining”, “Move Office to the rear”, “Unlock D02” or “Convert D10 to a bathroom” for a
                  flexible zone. Chain edits with commas. Depth changes move shared partitions. “Bigger”
                  defaults to 30 cm deeper. Try “Make it another 10 cm deeper”, “Undo” or “Redo”.
                  Each revision keeps the last 20 accepted requests. AI receives the room list and
                  up to four recent commands.
                </p>
              </details>
              {result.edit && <p className="hint">Last edit · {result.edit} · Type “undo” to preview the previous version</p>}
            </>
          )}
        </section>
      </main>
      <Inspector
        plan={plan}
        fullPlan={displayed}
        quality={quality}
        selected={selected}
        setSelected={setSelected}
        request={request}
        disabled={disabled}
        download={download}
        revisions={history}
      />
    </>
  )
}
