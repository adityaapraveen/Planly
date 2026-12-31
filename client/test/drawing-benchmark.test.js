import test from 'node:test'
import assert from 'node:assert/strict'
import {readReference,referenceFile,evaluateDrawing} from '../src/services/drawing-benchmark.mjs'
import {extractionQuality,extractionSnapshot,correctionMarker} from '../../backend/src/services/extraction-quality.js'

const original={sheetNumber:'A-101',title:'Floor   Plan',revision:'B',issueDate:null,discipline:null,
  evidence:{},fieldConfidence:{sheetNumber:1,title:.5,revision:.9}}
const human={...original,sheetNumber:'A101',evidence:{sheetNumber:correctionMarker,_extraction:extractionSnapshot(original)}}
const sheets=[{pageId:'p',pageNumber:1,quality:extractionQuality(human,{nativeExtractionStatus:'AVAILABLE',nativeText:'A-101'})}]
const values={p:{sheetNumber:'A101',title:'floor plan',revision:null,issueDate:null,discipline:'Structural'}}
test('keeps corrected values out of the benchmark and separates absence from misses',()=>{
  const report=evaluateDrawing(sheets,values)
  assert.deepEqual(report.summary,{labelled:5,graded:5,correct:1,present:3,agreedBlank:1,missing:1,extra:1,different:1})
  assert.equal(report.bands.Supported.different,1)
  assert.equal(report.fields.sheetNumber.correct,0)
  assert.equal(report.rows[0].predicted,'A-101')
})
test('blank entries, verified absences and missing historical predictions use distinct denominators',()=>{
  const result=evaluateDrawing([{pageId:'p'}],{p:{title:'  ',sheetNumber:'A101'}})
  assert.equal(result.summary.labelled,1)
  assert.equal(result.summary.graded,0)
  assert.equal(result.summary.present,0)
  const absence=evaluateDrawing(sheets,{p:{issueDate:null}})
  assert.equal(absence.summary.agreedBlank,1)
  assert.equal(absence.summary.present,0)
})
test('references round trip without predictions and reject different drawings, duplicate pages or malformed values',()=>{
  const file=referenceFile('drawing',sheets,values)
  const read=obj=>readReference(JSON.stringify(obj),'drawing',sheets)
  assert.deepEqual(read(file),values)
  assert.ok(!JSON.stringify(file).includes('A-101'))
  const [page]=file.pages
  for(const wrong of [{...file,drawingId:'other'},{...file,pages:[page,page]},
    {...file,pages:[{...page,number:2}]},{...file,pages:[{...page,fields:{title:123}}]},
    {...file,pages:[{...page,fields:{typo:'x'}}]}]) assert.throws(()=>read(wrong))
})
