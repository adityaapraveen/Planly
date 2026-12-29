// All locations are fractions of each displayed image. Solve the planar
// projective map using four correspondences, reserving the rest for testing.
function cross(a,b,p) {
  return (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
}

function orientation(points) {
  const signs = points.map((p,i)=>cross(p,points[(i+1)%4],points[(i+2)%4]))
  if (signs.every(n=>n>0.005)) return 1
  if (signs.every(n=>n< -0.005)) return -1
  throw Error('Choose four widely spaced corners in perimeter order, without crossing edges.')
}

export function project(h,[x,y]) {
  const w = h[6]*x+h[7]*y+1
  return [(h[0]*x+h[1]*y+h[2])/w,(h[3]*x+h[4]*y+h[5])/w]
}

function fit(from,to) {
  const rows = from.flatMap(([x,y],i)=>{
    const [u,v] = to[i]
    return [[x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v]]
  })
  for (let i=0;i<8;i++) {
    let pivot=i
    for (let j=i+1;j<8;j++) if (Math.abs(rows[j][i])>Math.abs(rows[pivot][i])) pivot=j
    const row = rows[pivot]
    if (Math.abs(row[i])<1e-9) throw Error('Unstable perspective. Retake the image closer to straight on.')
    rows[pivot]=rows[i]
    rows[i]=row.map(n=>n/row[i])
    for (let j=0;j<8;j++) if (j!==i) {
      const factor=rows[j][i]
      rows[j]=rows[j].map((n,k)=>n-factor*rows[i][k])
    }
  }
  const h=rows.map(row=>row[8])
  const weights=from.map(([x,y])=>1+h[6]*x+h[7]*y)
  if (Math.min(...weights)<=0 || Math.max(...weights)>10*Math.min(...weights))
    throw Error('Perspective too steep. Retake the image closer to straight on.')
  return h
}

// Two independent drawing spans guard against a wrong unit or stretched sheet.
// These thresholds are screening heuristics, not construction tolerances.
export function drawingScale(pairs,width,height,calibration) {
  const {a12,a14}=calibration
  if (![a12,a14].every(n=>Number.isFinite(n) && n>0 && n<=1e6))
    throw Error('Enter both known lengths in millimetres (up to 1,000,000 mm).')
  const [a,b,,d]=pairs.map(p=>p.drawing)
  const span=p=>Math.hypot((a[0]-p[0])*width,(a[1]-p[1])*height)
  const x=span(b),y=span(d)
  if (Math.min(x,y)<100) throw Error('Use drawing spans at least 100 pixels long for calibration.')
  if (Math.abs(cross(a,b,d))*width*height/(x*y)<0.5)
    throw Error('Use two dimensions at least 30° apart for calibration.')
  const first=a12/x, second=a14/y
  const mmPerPixel=(first+second)/2
  const relativeGap=Math.abs(first-second)/mmPerPixel
  if (relativeGap>0.02+1e-12)
    throw Error('Scales differ by '+(relativeGap*100).toFixed(2)+'%. Check units, corner order and drawing distortion. Maximum difference is 2%.')
  return {mmPerPixel,relativeGap}
}

export function assessSite({pairs,width,height,threshold,calibration}) {
  if (pairs.length<4) return null
  const drawing=pairs.slice(0,4).map(p=>p.drawing)
  const photo=pairs.slice(0,4).map(p=>p.photo)
  const sign=orientation(drawing)
  if (sign!==orientation(photo)) throw Error('Corner order differs. Check for a mirrored photo.')
  const forward=fit(photo,drawing)
  const inside=(quad,p)=>quad.every((a,i)=>sign*cross(a,quad[(i+1)%4],p)>=-1e-9)
  const checks=pairs.slice(4).map(({drawing:d,photo:p},i)=>{
    if (!inside(drawing,d) || !inside(photo,p)) throw Error('Keep both points inside the four corners.')
    if (i<2 && ['drawing','photo'].some(key=>pairs.slice(0,i+4).some(pair=>{
      const a=pair[key], b=key==='drawing'?d:p
      return Math.hypot(a[0]-b[0],a[1]-b[1])<(i && pair===pairs[4]?0.08:0.02)
    }))) throw Error('Use independent checkpoints away from corners and each other.')
    if (i>=2 && pairs.slice(0,6).some(pair=>['drawing','photo'].some(key=>{
      const a=pair[key], b=key==='drawing'?d:p
      return Math.hypot(a[0]-b[0],a[1]-b[1])<0.001
    }))) throw Error('Select a feature separate from the alignment and checkpoint landmarks.')
    const mapped=project(forward,p)
    return {mapped,offset:Math.hypot((mapped[0]-d[0])*width,(mapped[1]-d[1])*height)}
  })
  const scale=calibration ? drawingScale(pairs,width,height,calibration) : null
  const factor=scale?.mmPerPixel ?? 1
  const residual=checks.length>=2 ? Math.max(checks[0].offset,checks[1].offset)*factor : null
  // Keep a minimum one-rendered-pixel margin for calibrated estimates even
  // with perfect control points. Scale disagreement widens it with distance.
  const margin=pixels=>residual+(scale ? factor*(1+pixels*scale.relativeGap/2) : 0)
  const uncertain=residual===null || margin(0)>=threshold
  const findings=checks.slice(2).map(({mapped,offset:pixels})=>{
    const offset=pixels*factor
    const allowance=margin(pixels)
    return {mapped,offset,allowance,status:uncertain ? 'Field verification required'
      : offset>threshold+allowance ? 'Possible deviation'
      : offset+allowance>=threshold ? 'Field verification required' : 'Below review threshold'}
  })
  return {forward,residual,uncertain,findings,scale,unit:scale?'mm':'px'}
}
