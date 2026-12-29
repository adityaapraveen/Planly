import { useEffect, useState } from 'react'
import { BookOpen } from 'lucide-react'
import { apiFetch } from '../../services/api'
import { Button } from '../ui/Button'
import './FirmKnowledge.css'

const types = { STANDARD:'Standard', DETAIL:'Detail', CHECKLIST:'Checklist', PREFERENCE:'Historical preference' }
const empty = { kind:'STANDARD', title:'', citation:'', content:'' }

export function FirmKnowledge({ projectId, disabled, onChange }) {
  const url = '/api/projects/' + projectId + '/knowledge'
  const [library,setLibrary] = useState(null)
  const [pins,setPins] = useState([])
  const [draft,setDraft] = useState(null)
  const [query,setQuery] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  useEffect(() => {
    let current = true
    apiFetch(url).then(({data}) => {
      if (!current) return
      setLibrary(data)
      setPins(data.selected)
    }).catch(err => { if (current) setError(err.message) })
    return () => { current = false }
  },[url])

  const versions = library?.versions ?? []
  const latest = new Map()
  for (const entry of versions) {
    if (!latest.has(entry.documentId) || latest.get(entry.documentId).version < entry.version)
      latest.set(entry.documentId,entry)
  }
  const pinned = versions.filter(entry => pins.includes(entry.id))
  const changed = library && JSON.stringify(pins) !== JSON.stringify(library.selected)
  function toggle(entry) {
    const prior = pinned.find(v => v.documentId === entry.documentId)
    const remaining = pins.filter(id => id !== prior?.id)
    setPins(prior?.id === entry.id ? remaining : [...remaining,entry.id])
    setNotice('')
  }
  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const {data} = await apiFetch(url,{method:'POST',body:{...draft,approved:draft.kind !== 'PREFERENCE'}})
      setLibrary({...library,versions:[data.version,...versions]})
      setDraft(null)
      setQuery('')
      setNotice(data.version.kind === 'PREFERENCE' ? 'Preference saved for reference only.' : 'Approved. Select this version to use it in a project.')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  async function apply() {
    setBusy(true)
    setError('')
    try {
      await apiFetch(url,{method:'PATCH',body:{current:library.selected,selected:pins}})
      setLibrary({...library,selected:pins})
      setNotice('Project requirements updated. Run a new contractor review.')
      onChange()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  return (
    <details className="firm-library" id="firm-library">
      <summary><BookOpen size={17} /> Firm knowledge · {library?.selected.length ?? 0} applied</summary>
      <p>Private to your account across projects. Choose up to eight approved versions for this project. AI receives their titles and text when you run a review. Preferences stay out of reviews.</p>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {library && (
        <fieldset disabled={busy}>
          <div className="rfi-actions">
            <input type="search" placeholder="Find a standard, detail or source" aria-label="Search firm knowledge"
              value={query} onChange={e => setQuery(e.target.value)} />
            <Button variant="secondary" disabled={!!draft} onClick={() => {setDraft(empty);setNotice('')}}>New entry</Button>
          </div>
          {draft && (
            <form onSubmit={save}>
              <label>Entry type
                <select value={draft.kind} disabled={!!draft.previousId}
                  onChange={e => setDraft({...draft,kind:e.target.value})}>
                  {Object.entries(types).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              <label>Title<input required minLength={2} maxLength={100} value={draft.title}
                onChange={e => setDraft({...draft,title:e.target.value})} /></label>
              <label>Source and section<input required minLength={2} maxLength={180} value={draft.citation}
                placeholder="Office handbook, 2026 edition, §4.2" onChange={e => setDraft({...draft,citation:e.target.value})} /></label>
              <label>Reference text<textarea required minLength={8} maxLength={1000} rows={4} value={draft.content}
                onChange={e => setDraft({...draft,content:e.target.value})} /></label>
              <div className="rfi-actions">
                <Button type="submit">{draft.kind === 'PREFERENCE' ? 'Save preference' : 'Approve version'}</Button>
                <Button type="button" variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
              </div>
            </form>
          )}
          <div className="firm-entries">
            {versions.filter(v => [v.title,v.content,v.citation,types[v.kind]].join(' ').toLowerCase().includes(query.trim().toLowerCase())).map(v => (
              <article key={v.id}>
                <div className="rfi-actions">
                  {v.kind !== 'PREFERENCE' && <input type="checkbox" aria-label={'Use ' + v.title + ' v' + v.version}
                    disabled={pins.length >= 8 && !pinned.some(p => p.documentId === v.documentId)}
                    checked={pins.includes(v.id)} onChange={() => toggle(v)} />}
                  <strong>{v.title} · v{v.version}</strong>
                  <span>{types[v.kind]}</span>
                  {latest.get(v.documentId).id === v.id && (
                    <button type="button" disabled={!!draft} onClick={() => {
                      setNotice('')
                      setDraft({previousId:v.id,kind:v.kind,title:v.title,citation:v.citation,content:v.content})
                    }}>New version</button>
                  )}
                </div>
                <p>{v.content}</p>
                <small>{v.citation} · {v.kind === 'PREFERENCE' ? 'Recorded' : 'Approved'} by {v.author} · {new Date(v.createdAt).toLocaleDateString()}</small>
              </article>
            ))}
          </div>
          {changed && <div className="rfi-actions">
            <Button disabled={disabled} onClick={apply}>Apply to project ({pins.length})</Button>
            <Button variant="secondary" onClick={() => setPins(library.selected)}>Reset selection</Button>
            <small>{disabled ? 'Finish the current review or save draft edits first.' : 'Changing requirements invalidates the current review. Download drafts first.'}</small>
          </div>}
        </fieldset>
      )}
    </details>
  )
}
