import { useEffect, useRef, useState } from 'react'
import { ScanLine } from 'lucide-react'
import { getDrawingReport } from '../../api/drawings.api'
import { siteChecks } from '../../services/project.service'
import { imageOutline } from '../../services/site-landmarks.mjs'
import { assessSite } from '../../../../shared/site-check.mjs'
import { Button } from '../ui/Button'
import './SiteVerification.css'

const api = (import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? '' : 'http://localhost:3000')).replace(/\/$/,'')
const percent = ([x,y]) => ({left:x*100+'%',top:y*100+'%'})
const tag = i => i<4 ? 'A'+(i+1) : i<6 ? 'C'+(i-3) : 'P'+(i-5)

function Overlay({photo,pairs,h,opacity}) {
  const ref=useRef(null)
  useEffect(()=>{
    const node=ref.current
    // Conjugate the normalized homography by the actual display size.
    const observer=new ResizeObserver(([entry])=>{
      const {width:w,height:b}=entry.contentRect
      if (!w || !b) return
      const matrix=[h[0],h[3]*b/w,0,h[6]/w,h[1]*w/b,h[4],0,h[7]/b,0,0,1,0,h[2]*w,h[5]*b,0,1]
      node.firstChild.style.transform='matrix3d('+matrix.join(',')+')'
    })
    observer.observe(node)
    return ()=>observer.disconnect()
  },[h])
  const polygon=pairs.slice(0,4).map(({drawing:[x,y]})=>x*100+'% '+y*100+'%').join(',')
  return <div ref={ref} className="site-overlay" style={{clipPath:'polygon('+polygon+')',opacity}}>
    <img src={photo} alt="" />
  </div>
}

function ScaleReadout({scale}) {
  return <p className="site-scale">Estimated scale · {scale.mmPerPixel.toFixed(3)} mm/px · {(scale.relativeGap*100).toFixed(2)}% difference between references</p>
}

function Findings({result}) {
  const format=n=>n.toFixed(2)+' '+(result.unit ?? 'px')
  return <div className="site-findings">
    {result.scale && <ScaleReadout scale={result.scale}/>}
    <p>Worst independent checkpoint error · {format(result.residual)}</p>
    {result.uncertain && <p role="alert">Alignment uncertainty meets or exceeds your threshold. Retake the view or check on site.</p>}
    {result.findings.map((f,i)=><p key={i}><strong>P{i+1} · {f.status}</strong> · {format(f.offset)} offset
      {f.allowance!=null && ' · '+format(f.allowance)+' review margin'}</p>)}
    <p>{result.scale ? 'Estimates use your two dimensions. The review margin includes checkpoint error, one drawing pixel and scale disagreement.' : 'Offsets use rendered drawing pixels.'} Verify on site. These screening margins are not guaranteed error bounds.</p>
  </div>
}

function exportCheck(check) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify({...check,units:check.evidence.unit ?? 'drawing pixels',coordinates:'fractions from top left',notice:'Verify in field before acting.'},null,2)],{type:'application/json'}))
  a.download='site-check-'+check.evidence.date+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

function Comparison({page,drawing,saved,onSave,setDirty}) {
  const planImage=useRef(null)
  const siteImage=useRef(null)
  const [proposal,setProposal]=useState(null)
  const [corner,setCorner]=useState(0)
  const initial=saved?.evidence
  const [pairs,setPairs]=useState(initial?.pairs ?? [])
  const [pending,setPending]=useState(null)
  const [size,setSize]=useState(null)
  const [photo,setPhoto]=useState(null)
  const [opacity,setOpacity]=useState(.4)
  const [threshold,setThreshold]=useState(initial?.threshold ?? 10)
  const [metric,setMetric]=useState(!!initial?.calibration)
  const [lengths,setLengths]=useState(initial?.calibration ?? {a12:'',a14:''})
  const request=useRef(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [imageError,setImageError]=useState(false)
  const [done,setDone]=useState(false)
  const [today]=useState(()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10))
  useEffect(()=>()=>{if(photo) URL.revokeObjectURL(photo.url)},[photo])
  const geometry={pairs,...size,threshold:Number(threshold)}
  if (metric) geometry.calibration={a12:Number(lengths.a12),a14:Number(lengths.a14)}
  let result,warning
  if (size) {
    try { result=assessSite(geometry) }
    catch (err) { warning=err.message }
  }
  async function load(event) {
    const file=event.target.files[0]
    event.target.value=''
    if (!file) return
    setError('')
    setBusy(true)
    let url
    try {
      if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>15000000)
        throw Error('Choose a JPEG, PNG or WebP up to 15 MB.')
      const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
      const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
      if (initial && digest!==initial.digest) throw Error('Use the original photo for this saved comparison.')
      const img=new Image()
      url=URL.createObjectURL(file)
      img.src=url
      await img.decode()
      if (img.naturalWidth*img.naturalHeight>50000000) throw Error('Choose an image under 50 megapixels.')
      if (!saved) setDirty(true)
      setPhoto({url,digest})
    } catch(err) {
      if(url) URL.revokeObjectURL(url)
      setError(err.message)
    } finally {setBusy(false)}
  }
  const locked=!!saved || done || busy
  function suggest() {
    setError('')
    try {
      const plan=imageOutline(planImage.current)
      const site=imageOutline(siteImage.current)
      if (!plan || !site) {
        setError('No clear single outline in the '+(!plan?'drawing':'photo')+'. Pair landmarks manually.')
        return
      }
      const points=plan.map((drawing,i)=>({drawing,photo:site[i]}))
      assessSite({pairs:points,...size,threshold:1})
      setCorner(0)
      setProposal(points)
    } catch {
      setError('Could not align these outlines. Pair landmarks manually.')
    }
  }
  function mark(event,side) {
    if (locked || !size || !photo) return
    if (!proposal && (warning || pairs.length>=26 || !!pending!==(side==='photo'))) return
    const rect=event.currentTarget.getBoundingClientRect()
    const point=[(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height]
    setError('')
    if (proposal) {
      setProposal(proposal.map((pair,i)=>i===corner?{...pair,[side]:point}:pair))
      return
    }
    if (!pending) setPending(point)
    else {setPairs([...pairs,{drawing:pending,photo:point}]);setPending(null)}
  }
  async function submit(event) {
    event.preventDefault()
    if (locked || !photo || !result?.findings.length || pending) return
    const form=new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const body={...geometry,pageId:page.id,sheet:sheet?.sheetNumber ?? null,revision:sheet?.revision ?? null,
        digest:photo.digest,reference:form.get('reference'),
        approval:form.get('approval'),date:form.get('date'),confirmed:form.has('confirmed')}
      const payload=JSON.stringify(body)
      if (request.current?.payload!==payload) request.current={payload,id:crypto.randomUUID()}
      await onSave({...body,requestId:request.current.id})
      setDirty(false)
      setDone(true)
    } catch(err) {setError(err.message)}
    finally {setBusy(false)}
  }
  const sheet=drawing.sheetIndex.sheets.find(s=>s.pageId===page.id)
  return <form onSubmit={submit}>
    <p><a target="_blank" rel="noreferrer" href={'/drawings/'+drawing.id+'/report?page='+page.pageNumber}>
      {drawing.fileName} · Page {page.pageNumber} · {sheet?.sheetNumber || 'Unnumbered'} · {sheet?.revision || 'No revision tag'} ↗</a></p>
    {!photo && <label>{saved?'Reattach original image':'Site photo or scan'}<input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={load}/></label>}
    <p>The image stays in your browser. Saving stores a fingerprint, points, findings and the details below. Keep the original file for replay.</p>
    {!saved && <fieldset className="site-fields" disabled={locked}>
      <label>Capture date<input type="date" name="date" max={today} required /></label>
      <label>Location and photo reference<input name="reference" placeholder="East façade · IMG 42" maxLength={200} required /></label>
      <label>Approval reference<input name="approval" placeholder="Issue record and revision" maxLength={200} required /></label>
      <label>Measurement units<select value={metric?'mm':'px'} onChange={e=>{
        setMetric(e.target.value==='mm')
        setThreshold('')
      }}>
        <option value="px">Drawing pixels</option>
        <option value="mm">Estimated millimetres</option>
      </select></label>
      {metric && <>
        <p className="site-calibration">Enter two known, dimensioned lengths on the same flat drawing view. Start both at A1, using adjacent corners A2 and A4. Use spans at least 100 drawing pixels long, at least 30° apart. Planly checks that the scales agree within 2%. Both lengths can still share a unit error.</p>
        {['a12','a14'].map(key=><label key={key}>A1 to A{key[2]} (mm)
          <input required type="number" min="0.001" max="1000000" step="any" value={lengths[key]}
            onChange={e=>setLengths({...lengths,[key]:e.target.value})}/>
        </label>)}
      </>}
      <label>Review threshold ({metric?'mm':'px'})<input type="number" min="1" max="500" step="any" required value={threshold} onChange={e=>setThreshold(e.target.value)} /></label>
      <label><input type="checkbox" name="confirmed" required /> I confirmed this is the applicable approved drawing.</label>
    </fieldset>}
    {photo && !saved && <p>Use one flat surface. Pair four fixed corners in perimeter order (A1–A4), then two other stationary landmarks (C1–C2) spaced apart inside it. Finally pair each feature to inspect (P1–P20). Use the same locations in both views.</p>}
    {proposal && <div className="site-findings">
      <strong>Review suggested outlines</strong>
      <p>Confirm that A1–A4 mark the same physical corners in both images. Select a corner and click either view to correct it. The detector only checks outline shape.</p>
      <div className="site-actions">
        <select aria-label="Adjust corner" value={corner} onChange={e=>setCorner(Number(e.target.value))}>
          {proposal.map((_,i)=><option key={i} value={i}>{tag(i)}</option>)}
        </select>
        <Button type="button" onClick={()=>{
          try {
            assessSite({pairs:proposal,...size,threshold:1})
            setPairs(proposal)
            setProposal(null)
            setError('')
          } catch(err) {setError(err.message)}
        }}>Confirm corners</Button>
        <Button type="button" variant="secondary" onClick={()=>{setProposal(null);setError('')}}>Use manual points</Button>
      </div>
    </div>}
    {photo && !locked && !proposal && <div className="site-actions">
      {!pairs.length && !pending && <Button type="button" disabled={!size} onClick={suggest}>Suggest corners</Button>}
      <strong aria-live="polite">{warning?'Check references or undo the last pair':pairs.length===26?'Point limit reached':tag(pairs.length)+' · Select on '+(pending?'photo':'drawing')}</strong>
      <Button type="button" variant="secondary" disabled={!pending&&!pairs.length} onClick={()=>pending?setPending(null):setPairs(pairs.slice(0,-1))}>Undo</Button>
    </div>}
    {result?.scale && result.residual==null && <ScaleReadout scale={result.scale}/>}
    {warning && <p role="alert">{warning}</p>}
    {result && photo && <label>Photo overlay · {Math.round(opacity*100)}% <input type="range" min="0" max="1" step=".05" value={opacity} onChange={e=>setOpacity(Number(e.target.value))}/></label>}
    <div className="site-views">
      {['drawing','photo'].map(side=>(side==='drawing'||photo) && <div key={side}>
        <strong>{side==='drawing'?'Drawing · rings show projected positions':'Site image'}</strong>
        <div className={'site-view '+side} onClick={e=>mark(e,side)}>
          {side==='drawing'?<>
            <img ref={planImage} crossOrigin="anonymous" src={api+page.imageUrl} alt="Drawing page" onError={()=>setImageError(true)} onLoad={e=>setSize({width:e.target.naturalWidth,height:e.target.naturalHeight})}/>
            {result && photo && <Overlay photo={photo.url} h={result.forward} pairs={pairs} opacity={opacity}/>}
            {result?.findings.map((f,i)=><i key={i} style={percent(f.mapped)} title={'P'+(i+1)+' projected'}/>)}
            {pending && <b style={percent(pending)}>{tag(pairs.length)}</b>}
          </>:<img ref={siteImage} src={photo.url} alt="Site capture"/>}
          {(proposal ?? pairs).map((pair,i)=><b className={proposal && corner===i?"site-selected":""} key={i} style={percent(pair[side])}>{tag(i)}</b>)}
        </div>
      </div>)}
    </div>
    {imageError && <p role="alert">Drawing image unavailable. Reopen the drawing to refresh its link.</p>}
    {result?.residual!=null && <Findings result={result}/>}
    {error && <p role="alert">{error}</p>}
    {!saved && <Button disabled={locked || !result?.findings.length || !!pending || !!imageError}>{done?'Saved to project':'Save site check'}</Button>}
  </form>
}

export function SiteVerification({projectId,drawings}) {
  const [dirty,setDirty]=useState(false)
  const [history,setHistory]=useState(null)
  const [drawing,setDrawing]=useState(null)
  const [pageId,setPageId]=useState('')
  const [saved,setSaved]=useState(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const available=drawings.filter(d=>d.status==='COMPLETED' && !drawings.some(r=>r.revisionOfId===d.id))
  const page=drawing?.pages.find(p=>p.id===pageId)
  async function load(id,check=null) {
    setError('')
    setBusy(true)
    try {
      if (!id) setHistory((await siteChecks(projectId)).data)
      else {
        const report=(await getDrawingReport(id)).data.drawing
        if (!report.pages.length) throw Error('No rendered pages available.')
        setDrawing(report)
        setSaved(check)
        setPageId(check?.evidence.pageId ?? report.pages[0].id)
      }
    } catch(err) {setError(err.message)}
    finally {setBusy(false)}
  }
  function canLeave() {
    if (dirty && !window.confirm('Discard this unsaved site comparison?')) return false
    setDirty(false)
    return true
  }
  async function save(body) {
    const {check}=(await siteChecks(projectId,body)).data
    setHistory({...history,checks:[check,...history.checks]})
  }
  return <section className="project-intelligence-section site-check" aria-label="Site-to-drawing verification">
    <div className="project-intelligence-title">
      <div className="project-intelligence-icon"><ScanLine /></div>
      <div><h2>Site-to-drawing verification</h2>
        <p>Align a dated image with a drawing and flag possible deviations for field review.</p></div>
    </div>
    <div className="site-actions">
      {!history ? <Button disabled={busy} onClick={()=>load()}>Open site checks</Button> :
        drawing ? <Button variant="secondary" onClick={()=>{if(canLeave()){setDrawing(null);setSaved(null)}}}>Back to site checks</Button> :
          <Button variant="secondary" disabled={busy} onClick={()=>setHistory(null)}>Close site checks</Button>}
      {history && !drawing && (available.length?
        <select aria-label="Choose current drawing" value="" disabled={busy} onChange={e=>load(e.target.value)}>
          <option value="" disabled>Choose current drawing</option>
          {available.map(d=><option key={d.id} value={d.id}>{d.fileName}</option>)}
        </select>:<span>Complete analysis on a current drawing first.</span>)}
      {drawing && !saved && <select aria-label="Drawing page" value={pageId} onChange={e=>{if(canLeave()) setPageId(e.target.value)}}>
        {drawing.pages.map(p=><option key={p.id} value={p.id}>Page {p.pageNumber}</option>)}
      </select>}
      {busy && <span role="status">Loading…</span>}
    </div>
    {error && <p role="alert">{error}</p>}
    {page && <>
      {saved?.evidence.calibration && <p>A1 to A2 · {saved.evidence.calibration.a12} mm · A1 to A4 · {saved.evidence.calibration.a14} mm</p>}
      {saved && <p>{saved.evidence.reference} · {saved.evidence.date} · {saved.evidence.approval} · {saved.evidence.threshold} {saved.evidence.unit ?? "px"} threshold</p>}
      <Comparison setDirty={setDirty} key={pageId} page={page} drawing={drawing} saved={saved} onSave={save}/>
      {!saved && <p>Save before switching pages or leaving. Unsaved points will be cleared.</p>}
    </>}
    {history && !drawing && <div className="site-history">
      <strong>{history.more?'Recent site checks':'Saved site checks'} ({history.checks.length})</strong>
      {history.checks.map(check=>{
        const e=check.evidence
        return <details key={check.id}>
          <summary>{e.date} · {e.reference} · {e.fileName} p. {e.pageNumber} {check.stale && '· Recheck revision'}</summary>
          <p>{e.sheet} {e.revision} · {e.approval} · {e.threshold} {e.unit ?? "px"} threshold</p>
          <Findings result={{...e,uncertain:e.uncertain ?? (e.residual>=e.threshold)}}/>
          <div className="site-actions">
            {!check.stale && <Button disabled={busy} onClick={()=>load(e.drawingId,check)}>Replay comparison</Button>}
            <Button variant="secondary" onClick={()=>exportCheck(check)}>Export evidence</Button>
          </div>
        </details>
      })}
    </div>}
  </section>
}
