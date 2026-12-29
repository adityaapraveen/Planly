import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareSheets, parseDeclaration } from '../src/services/coordination.js'
import { solidHeader, compareSolids } from '../../shared/coordination-solids.mjs'

const page = (discipline,nativeText) => ({discipline,nativeText,nativeExtractionStatus:'AVAILABLE'})
test('pairs explicit facts across five disciplines with normalized metric values',()=>{
  const {rows,sheets} = compareSheets([
    page('Arch','Level L1 EL. -0.5 m\nGrid A X 6100 mm\nDoor D01 width 0.9 m'),
    page('Structural','Level L1 elevation -500 mm\nGrid A X 6 m'),
    page('Electrical','AHU-1 power 5000 W'),
    page('Mechanical','AHU-1 power 5 kW\nPump-1 room B'),
    {sheetNumber:'P-101',ocrStatus:'AVAILABLE',ocrText:'Pump-1 room A\nD01 width 80 cm'}
  ])
  assert.equal(sheets[4].source,'OCR')
  assert.equal(sheets[4].inferred,true)
  assert.equal(rows.length,5)
  assert.deepEqual(rows.filter(r=>r.status==='Matching text').map(r=>r.tag),['L1','AHU-1'])
  assert.deepEqual(rows.filter(r=>r.status==='Suspected conflict').map(r=>r.delta),[100,100,null])
})
test('rejects guesses, repeated values and same-discipline pairings',()=>{
  for (const line of ['D01 width 900','Grid A X 500 V','Door D01 width -3 m','AHU-1 rooming','P-1 room TBD','D01 height 3 m approx'])
    assert.equal(parseDeclaration(line),null)
  const a = page('Architectural','D01 width 900 mm\nD01 width 90 cm\nD01 height 2 m')
  const b = page('A','D01 width 910 mm')
  const result = compareSheets([a,b,page('Civil','D01 width 120 cm')])
  assert.equal(result.unpaired,2)
  assert.equal(result.rows.length,0)
  assert.equal(result.sheets[0].count,2)
  const {rows} = compareSheets([a,page('S','D01 width 900 mm\nD01 width 1 m')])
  assert.equal(rows[0].status,'Ambiguous')
  assert.equal(rows[0].delta,null)
})
test('bounds evidence and counts skipped comparisons',()=>{
  const pages = Array.from({length:40},(_,i)=>page(i%2?'A':'S','D01 width 1 m\n'+'a'.repeat(40001)))
  const result = compareSheets(pages)
  assert.equal(result.sheets[0].truncated,true)
  assert.equal(result.rows.length,150)
  assert.equal(result.omitted,250)
})
const sheets = ['A','M'].map(discipline=>({discipline,reviewed:true,sheet:discipline+'101'}))
const csv = solidHeader+'\nA101,W1,BASE,0,0,0,100,100,100\nM101,D1,BASE,50,-20,90,110,30,120'
test('requires positive intersection in every axis',()=>{
  assert.deepEqual(compareSolids(csv,sheets).rows[0].spans,[50,30,10])
  for (const z of [100,101]) assert.equal(compareSolids(csv.replace(',90,',','+z+','),sheets).overlaps,0)
})
test('refuses ambiguous sheet references and invalid coordinates',()=>{
  for (const invalid of [csv.replace('BASE','OTHER'),csv.replace('W1','d1'),csv.replace('50,','120,'),csv.replace('50,','0.5,')])
    assert.throws(()=>compareSolids(invalid,sheets))
  assert.throws(()=>compareSolids(csv,[...sheets,sheets[0]]))
  assert.throws(()=>compareSolids(csv,[sheets[0],{...sheets[1],reviewed:false}]))
})
