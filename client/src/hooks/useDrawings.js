import { useState, useEffect, useCallback } from 'react'
import { getDrawings } from '../services/drawing.service'
import { inAnalysis, monitorDrawings } from '../services/drawing-monitor.mjs'

export function useDrawings(projectId) {
  const [snapshot,setSnapshot]=useState(null)
  const [generation,setGeneration]=useState(0)
  const refetch=useCallback(()=>setGeneration(n=>n+1),[])
  useEffect(()=>{
    if (!projectId) return
    const controller=new AbortController()
    let stop
    async function read() {
      const response=await getDrawings(projectId,controller.signal)
      if (!Array.isArray(response?.data?.drawings)) throw Error('Drawing list unavailable.')
      return response.data.drawings
    }
    const publish=drawings=>setSnapshot({projectId,generation,drawings})
    read().then(drawings=>{
      if (controller.signal.aborted) return
      publish(drawings)
      if (drawings.some(inAnalysis)) {
        stop=monitorDrawings({read,publish,paused:message=>setSnapshot(old=>({...old,paused:message}))})
      }
    }).catch(error=>{
      if (!controller.signal.aborted) setSnapshot({projectId,generation,drawings:[],error:error.message})
    })
    return ()=>{stop?.();controller.abort()}
  },[projectId,generation])

  const current=snapshot?.projectId===projectId && snapshot.generation===generation
  return {drawings:current?snapshot.drawings:[],loading:!current,error:current?snapshot.error:null,
    paused:current?snapshot.paused:null,refetch}
}
