import test from 'node:test'
import assert from 'node:assert/strict'
import {extractionQuality,extractionSnapshot,correctionMarker} from '../src/services/extraction-quality.js'

const sheet={sheetNumber:'A101',revision:'A',title:'Ground floor',discipline:'Architecture',
  fieldConfidence:{sheetNumber:.95,title:.8,revision:1},evidence:{title:'Title block'}}
const page={nativeExtractionStatus:'AVAILABLE',nativeText:'A101 - Plan\nA\nGround    Floor',
  ocrStatus:'AVAILABLE',ocrText:'Sheet no. A101\nREV: A'}
test('scores each available source once, ignores short isolated codes and marks absent confidence',()=>{
  const {fields:f}=extractionQuality(sheet,page)
  assert.equal(f.sheetNumber.score,97)
  assert.equal(f.title.score,78)
  assert.equal(f.revision.score,80)
  assert.deepEqual(f.revision.matches.map(m=>m.source),['OCR'])
  assert.equal(f.discipline.band,'Unscored')
  assert.equal(f.issueDate.band,'Missing')
})
test('ignores substring collisions and failed extraction sources',()=>{
  const {fields}=extractionQuality(sheet,{...page,nativeText:'A1010\nNOT A101',ocrStatus:'FAILED'})
  assert.equal(fields.sheetNumber.score,57)
  assert.equal(fields.sheetNumber.matches.length,0)
})
test('keeps original prediction after edits and abstains on overwritten legacy evidence',()=>{
  const original=extractionSnapshot(sheet,{mode:'Vision'})
  const edited={...sheet,title:'Lobby',evidence:{title:correctionMarker,_extraction:original}}
  const {fields}=extractionQuality(edited,page)
  assert.equal(fields.title.prediction.value,'Ground floor')
  assert.equal(fields.title.corrected,true)
  assert.equal(extractionQuality({...edited,evidence:{title:correctionMarker}},page).fields.title.prediction,null)
})
