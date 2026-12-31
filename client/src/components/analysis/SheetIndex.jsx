import { useMemo, useState } from 'react'
import { AlertTriangle, Check, ChevronDown, ChevronUp, Save } from 'lucide-react'
import { Button } from '../ui/Button'

const FIELDS = [
  { key: 'sheetNumber', label: 'Sheet number', placeholder: 'A101' },
  { key: 'title', label: 'Sheet title', placeholder: 'Floor plan' },
  { key: 'discipline', label: 'Discipline', placeholder: 'Architectural' },
  { key: 'revision', label: 'Revision', placeholder: 'P2' },
  { key: 'issueDate', label: 'Issue date', placeholder: 'As printed' },
]

const editableValues = (sheet) => Object.fromEntries(
  FIELDS.map(({ key }) => [key, sheet[key] || '']),
)

function formatConfidence(value) {
  if (value == null) return "—"
  const confidence = Number(value)
  if (!Number.isFinite(confidence)) return '—'
  return `${Math.round(confidence * 100)}%`
}

function FieldScore({quality,changed}) {
  if (changed) return <small>Unsaved edit</small>
  if (quality?.corrected) return <small>Human edit</small>
  if (!quality) return <small>Unscored</small>
  return <small data-band={quality.band}>{quality.band}{quality.score!=null && ' · '+quality.score+'/100'}</small>
}

function SheetRow({ sheet, saving, onSave, onConfirm }) {
  const [values, setValues] = useState(() => editableValues(sheet))
  const [showEvidence, setShowEvidence] = useState(false)

  const changes = useMemo(() => Object.fromEntries(
    FIELDS
      .filter(({ key }) => values[key] !== (sheet[key] || ''))
      .map(({ key }) => [key, values[key] || null]),
  ), [sheet, values])
  const hasChanges = Object.keys(changes).length > 0
  const reviewed = ['CORRECTED', 'CONFIRMED'].includes(sheet.reviewStatus)

  return (
    <article className="sheet-index-row">
      <div className="sheet-index-row-head">
        <div>
          <strong>PDF page {sheet.pageNumber}</strong>
          <span className={`sheet-review-status ${sheet.reviewStatus.toLowerCase()}`}>
            {sheet.reviewStatus.replaceAll('_', ' ')}
          </span>
        </div>
        <span className="sheet-overall-confidence">
          {sheet.quality?.mode} · Original confidence {formatConfidence(sheet.confidence)}
        </span>
      </div>

      <div className="sheet-metadata-grid">
        {FIELDS.map(({ key, label, placeholder }) => (
          <label className="sheet-metadata-field" key={key}>
            <span>
              {label}
              <FieldScore quality={sheet.quality?.fields[key]} changed={Object.hasOwn(changes,key)} />
            </span>
            <input
              value={values[key]}
              placeholder={placeholder}
              maxLength={500}
              onChange={(event) => setValues((current) => ({
                ...current,
                [key]: event.target.value,
              }))}
            />
          </label>
        ))}
      </div>

      <div className="sheet-index-row-actions">
        <button
          type="button"
          className="sheet-evidence-toggle"
          onClick={() => setShowEvidence((current) => !current)}
        >
          {showEvidence ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          {showEvidence ? 'Hide AI evidence' : 'Show AI evidence'}
        </button>
        <div>
          {!reviewed && !hasChanges && (
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => onConfirm(sheet.id)}
            >
              <Check size={14} /> Confirm
            </Button>
          )}
          <Button
            disabled={!hasChanges || saving}
            onClick={() => onSave(sheet.id, changes)}
          >
            <Save size={14} /> {saving ? 'Saving…' : 'Save corrections'}
          </Button>
        </div>
      </div>

      {showEvidence && (
        <div className="sheet-evidence-grid">
          <div className="score-guide">
            <strong>How the review score works</strong>
            <p>Up to 60 points from the original confidence, plus 30 for a PDF text match or 20 for OCR. Matching both adds 40 total. Supported starts at 80, Review at 50. Lower scores need closer inspection.</p>
            <p>Page text can repeat a wrong value. Check the title block before confirming. Scores guide review and do not predict accuracy.</p>
            <p>Available text · {sheet.quality?.sources.join(' and ') || 'None'} {sheet.quality?.model && ' · '+sheet.quality.model}</p>
          </div>
          {FIELDS.map(({ key, label }) => {
            const field=sheet.quality?.fields[key]
            const original=field?.prediction
            return <div key={key}>
              <strong>{label} · {field?.band ?? 'Unscored'}</strong>
              {original ? <>
                <p>Original · {original.value || 'Missing'} · {formatConfidence(original.confidence)}</p>
                <p>{original.evidence || 'No model evidence recorded.'}</p>
                {field.matches.map(m=><p key={m.source}>{m.source} · <q>{m.line}</q></p>)}
                {original.value && !field.matches.length && <p>No matching line in the checked text.</p>}
                {field.corrected && <p>Edited by reviewer. Original score {field.score ?? 'unavailable'}.</p>}
              </> : <p>Original extraction unavailable.</p>}
            </div>
          })}
        </div>
      )}
    </article>
  )
}

export function SheetIndex({ sheetIndex, analysisStatus, savingSheetId, onSave, onConfirm }) {
  const [expanded, setExpanded] = useState(true)
  const sheets = sheetIndex?.sheets || []
  const attention=sheets.flatMap(sheet=>Object.values(sheet.quality?.fields ?? {}))
    .filter(field=>!field.corrected && field.band!=='Supported').length
  const diagnostics = sheetIndex?.diagnostics || []
  const summary = sheetIndex?.summary || {}

  return (
    <section className="sheet-index-card">
      <button
        type="button"
        className="sheet-index-heading"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
      >
        <div>
          <span className="sheet-index-eyebrow">Drawing-set intelligence</span>
          <h2>Sheet index</h2>
          <p>
            {sheets.length > 0
              ? `${summary.indexedSheets || sheets.length} indexed · ${summary.needsReview || 0} need review`
              : analysisStatus === 'PENDING' || analysisStatus === 'PROCESSING'
                ? 'Metadata will appear as soon as this analysis finishes.'
                : 'Run an analysis to extract sheet metadata.'}
          </p>
        </div>
        {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>

      {expanded && (
        <div className="sheet-index-content">
          {attention>0 && <p className="score-notice">{attention} fields have limited evidence or missing values. Open AI evidence for details.</p>}
          {diagnostics.length > 0 && (
            <div className="sheet-diagnostics" aria-label="Sheet index warnings">
              {diagnostics.map((diagnostic) => (
                <div className={`sheet-diagnostic ${diagnostic.severity}`} key={`${diagnostic.code}-${diagnostic.sheetIds.join('-')}`}>
                  <AlertTriangle size={15} />
                  <span>{diagnostic.message}</span>
                </div>
              ))}
            </div>
          )}

          {sheets.length === 0 ? (
            <p className="sheet-index-empty">
              Sheet metadata has not been extracted for this drawing yet.
            </p>
          ) : sheets.map((sheet) => (
            <SheetRow
              key={`${sheet.id}-${sheet.updatedAt}`}
              sheet={sheet}
              saving={savingSheetId === sheet.id}
              onSave={onSave}
              onConfirm={onConfirm}
            />
          ))}
        </div>
      )}
    </section>
  )
}
