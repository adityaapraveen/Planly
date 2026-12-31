// Find prominent connected outlines in a bounded grayscale raster. Require
// edge support along all four sides so text and isolated dots don't qualify.
export function detectOutline(gray,w,h) {
  if (w<64 || h<64 || Math.max(w,h)>720 || gray.length!==w*h) return null
  const edges=new Uint8Array(w*h)
  for (let y=1;y<h-1;y++) for (let x=1;x<w-1;x++) {
    const i=y*w+x
    if (Math.abs(gray[i-1]-gray[i+1])+Math.abs(gray[i-w]-gray[i+w])>=55) edges[i]=1
  }
  const queue=new Int32Array(w*h)
  const candidates=[]
  const directions=[[-1,-1],[1,-1],[1,1],[-1,1]]
  const neighbours=[-w-1,-w,-w+1,-1,1,w-1,w,w+1]
  for (let start=0;start<edges.length;start++) {
    if (edges[start]!==1) continue
    queue[0]=start
    edges[start]=2
    let count=1
    for (let j=0;j<count;j++) {
      for (const step of neighbours) {
        const next=queue[j]+step
        if (edges[next]!==1) continue
        edges[next]=2
        queue[count++]=next
      }
    }
    if (count<Math.min(w,h)) continue
    const corners=directions.map(([dx,dy])=>{
      let best=-Infinity,point
      for(let j=0;j<count;j++) {
        const x=queue[j]%w,y=Math.floor(queue[j]/w)
        if (dx*x+dy*y>best) {
          best=dx*x+dy*y
          point=[x,y]
        }
      }
      return point
    })
    if (corners.some(([x,y])=>x<4 || y<4 || x>=w-4 || y>=h-4)) continue
    let area=0
    const supported=corners.every(([x,y],i)=>{
      const [u,v]=corners[(i+1)%4]
      area+=(x*v-y*u)/2
      const length=Math.hypot(u-x,v-y)
      if (length<.2*Math.min(w,h)) return false
      let hits=0
      for(let k=0;k<60;k++) {
        const pos=Math.round(y+(v-y)*k/60)*w+Math.round(x+(u-x)*k/60)
        if (edges[pos] || neighbours.some(n=>edges[pos+n])) hits++
      }
      return hits>=51
    })
    if (supported && area>.12*w*h) candidates.push({area,corners})
  }
  candidates.sort((a,b)=>b.area-a.area)
  if (!candidates.length) return null
  const best=candidates[0]
  if (candidates.slice(1).some(c=>c.area>.65*best.area &&
    c.corners.some(([x,y],i)=>Math.hypot(x-best.corners[i][0],y-best.corners[i][1])>.04*Math.min(w,h)))) return null
  return best.corners.map(([x,y])=>[(x+.5)/w,(y+.5)/h])
}

export function imageOutline(image) {
  const canvas=document.createElement('canvas')
  const ratio=Math.min(1,720/Math.max(image.naturalWidth,image.naturalHeight))
  const w=canvas.width=Math.round(image.naturalWidth*ratio)
  const h=canvas.height=Math.round(image.naturalHeight*ratio)
  if (!w || !h) return null
  const context=canvas.getContext('2d')
  context.fillStyle='white'
  context.fillRect(0,0,w,h)
  context.drawImage(image,0,0,w,h)
  const {data}=context.getImageData(0,0,w,h)
  const gray=new Uint8Array(w*h)
  for(let i=0;i<gray.length;i++) gray[i]=(data[4*i]+2*data[4*i+1]+data[4*i+2])/4
  return detectOutline(gray,w,h)
}
