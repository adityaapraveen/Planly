export const inAnalysis = d => d.status==='PENDING' || d.status==='PROCESSING'

export function coordinationState(drawings) {
  const completed=drawings.filter(d=>d.status==='COMPLETED')
  const pending=drawings.filter(inAnalysis).length
  const failed=drawings.filter(d=>d.status==='FAILED').length
  // Keep a stable comparison across pending → processing transitions.
  const revision=JSON.stringify(completed.map(d=>[d.id,d.updatedAt]).sort())
  return {revision,pending,failed,ready:completed.length>0}
}

// No overlapping requests. Background tabs pause and resume with one fresh read.
export function monitorDrawings({read,publish,paused,visibility=document,schedule=setTimeout,cancel=clearTimeout}) {
  let timer,attempt=0,failures=0,stopped=false,running=false
  function stop() {
    stopped=true
    cancel(timer)
    visibility.removeEventListener('visibilitychange',changed)
  }
  function changed() {
    cancel(timer)
    if (!visibility.hidden && !running) tick()
  }
  async function tick() {
    if (visibility.hidden || stopped || running) return
    running=true
    try {
      const rows=await read()
      if (stopped) return
      publish(rows)
      if (!rows.some(inAnalysis)) return stop()
      failures=0
    } catch(error) {
      if (stopped) return
      if (++failures>=3 || [401,403,404].includes(error.status)) {
        stop()
        paused('Could not refresh drawing status.')
        return
      }
    } finally {
      running=false
    }
    if (++attempt>=32) {
      stop()
      paused('Analysis is taking longer than expected.')
    } else timer=schedule(tick,Math.min(15000,3000+attempt*1000))
  }
  visibility.addEventListener('visibilitychange',changed)
  timer=schedule(tick,3000)
  return stop
}
