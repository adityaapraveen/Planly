import test from 'node:test'
import assert from 'node:assert/strict'
import {detectOutline} from '../src/services/site-landmarks.mjs'

function raster(...shapes) {
  const pixels=new Uint8Array(320*240)
  for(const points of shapes) points.forEach(([x,y],i)=>{
    const [u,v]=points[(i+1)%points.length]
    for(let j=0;j<=400;j++) pixels[Math.round(y+(v-y)*j/400)*320+Math.round(x+(u-x)*j/400)]=255
  })
  return pixels
}
test('orders perspective corners clockwise from top left despite small inner details',()=>{
  const corners=[[40,30],[280,50],[250,210],[65,200]]
  const found=detectOutline(raster(corners,[[80,100],[110,100],[110,140],[80,140]]),320,240)
  corners.forEach(([x,y],i)=>assert.ok(Math.hypot(found[i][0]*320-x,found[i][1]*240-y)<4))
})
test('declines blanks, lines, page borders and competing outlines',()=>{
  const box=x=>[[x,50],[x+115,50],[x+115,190],[x,190]]
  for(const image of [raster(),raster([[40,30],[280,210]]),raster(box(2)),raster(box(15),box(180))])
    assert.equal(detectOutline(image,320,240),null)
})
