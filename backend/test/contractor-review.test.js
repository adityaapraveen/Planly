import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSources, simulate } from '../src/services/contractor-review.js'

const page = {
  drawingId:'drawing', drawing:{fileName:'plan.pdf'},pageNumber:2,sheet:{sheetNumber:'A101'},
  nativeExtractionStatus:'AVAILABLE',nativeText:'D01 width 900 mm\nFloor finish TBC\nRefer to window schedule',
  sheetReferences:[],issues:[{title:'Window schedule',explanation:'Schedule unclear'}]
}
const {sources} = buildSources([page])
const item = {
  status:'ANSWERED', question:'What width applies to D01?',reason:'The specified width is 900 mm.',
  citations:[{source:'S1',quote:'D01 width 900 mm'}]
}
const run = (...items) => simulate(sources,async()=>JSON.stringify({items}))

test('separates likely answers and draft questions and maps sources to real pages', async()=>{
  const result = await run(item,
    {status:'MISSING',question:'Can you supply the referenced window schedule?',reason:'No schedule in these excerpts.',citations:[{source:'S1',quote:'Refer to window schedule'}]},
    {status:'AMBIGUOUS',question:'Which floor finish should be priced?',reason:'Finish still undecided.',citations:[{source:'S1',quote:'Floor finish TBC'}]})
  assert.deepEqual(result.items.map(i=>i.status),['MISSING','AMBIGUOUS','ANSWERED'])
  assert.equal(result.items[0].citations[0].pageNumber,2)
  assert.equal(result.items[0].citations[0].drawingId,'drawing')
})

test('rejects invented sources, quotes and dimensions, single-sided conflicts and finding-only answers', async()=>{
  const result = await run(
    {...item,citations:[{source:'S9',quote:'D01 width 900 mm'}]},
    {...item,citations:[{source:'S1',quote:'D01 width 800 mm'}]},
    {...item,reason:'Specify 950 mm.'},
    {...item,status:'CONFLICTING'},
    {...item,question:'Is a window schedule present?',reason:'It is present.',citations:[{source:'S2',quote:'Window schedule'}]})
  assert.equal(result.items.length,0)
  assert.equal(result.discarded,5)
  assert.equal(result.mode,'CHECKS_ONLY')
})

test('preserves exact page conflicts during outages and prevents contradictory generated answers', async()=>{
  const {sources:conflict} = buildSources([{...page,nativeText:'D01 width 900 mm\nD01 width 1 m'}])
  for (const generate of [async()=>{throw Error('provider')},async()=>'malformed',async()=>JSON.stringify({items:[item]}),
    async()=>JSON.stringify({items:[{...item,question:'Which width is noted?',citations:[{source:'S1',quote:'900 mm'}]}]})]) {
    const result = await simulate(conflict,generate)
    assert.equal(result.items.length,1)
    assert.equal(result.items[0].status,'CONFLICTING')
    assert.equal(result.items[0].citations.length,2)
  }
})

test('keeps OCR attribution and a bounded source budget', ()=>{
  const input = buildSources([{...page,nativeText:'',ocrStatus:'AVAILABLE',ocrText:'X'.repeat(40000)}])
  assert.equal(input.sources[0].kind,'OCR')
  assert.equal(input.truncated,true)
  assert.ok(input.sources.reduce((sum,s)=>sum+s.text.length,0)<=26000)
})

test('unresolved questions take precedence over duplicate answers', async()=>{
  const report = await run(item,{...item,status:'AMBIGUOUS',reason:'Check the opening type before ordering.'})
  assert.deepEqual(report.items.map(i=>i.status),['AMBIGUOUS'])
})

test('accepts distinct quoted pages for conflicting statements and ignores failed extraction', async()=>{
  const second = {...page,pageNumber:3,nativeText:'D01 width 800 mm',issues:[]}
  const input = buildSources([{...page,issues:[]},second,{...second,nativeExtractionStatus:'FAILED'}])
  assert.equal(input.sources.length,2)
  const conflict = {...item,status:'CONFLICTING',reason:'Two widths are shown.',citations:[
    ...item.citations,{source:'S2',quote:'D01 width 800 mm'}
  ]}
  const result = await simulate(input.sources,async()=>JSON.stringify({items:[conflict]}))
  assert.deepEqual(result.items[0].citations.map(c=>c.pageNumber),[2,3])
  assert.equal(result.fixedCount,0)
})

test('requires drawing evidence alongside versioned firm guidance', async()=>{
  const standard = {source:'K1',kind:'Requirement',entryId:'id',category:'STANDARD',title:'Finish',citation:'Guide A',version:2,text:'Specify the finish.'}
  const firm = {source:'K1',quote:standard.text}
  const drawing = {source:'S1',quote:'Floor finish TBC'}
  const q = {question:'What finish governs?',reason:'Schedule is incomplete.',status:'CONFLICTING'}
  const result = await simulate([...sources,standard],async()=>JSON.stringify({items:[
    {...q,citations:[firm]},
    {...q,citations:[drawing,{...firm,quote:'Invented requirement'}]},
    {...q,citations:[firm,drawing]}
  ]}))
  assert.equal(result.discarded,2)
  assert.equal(result.items.length,1)
  assert.equal(result.items[0].citations[0].citation,'Guide A')
  assert.equal(result.items[0].citations[0].version,2)
})

test('matches a complete pending note against a selected reference during a provider outage', async()=>{
  const ref = {source:'K1',kind:'Requirement',entryId:'id',category:'STANDARD',title:'Finish',citation:'Guide',version:1,text:'Lobby floor finish must be specified before ordering.'}
  const page = {source:'S1',kind:'PDF',text:'A101 - Synthetic lobby plan\nLobby floor finish TBC\nDoor D01 width 900 mm',drawingId:'A',pageNumber:1}
  const offline = async()=>{throw Error('Unavailable')}
  const result = await simulate([page,ref],offline)
  assert.equal(result.mode,'CHECKS_ONLY')
  assert.equal(result.items[0].method,'PLACEHOLDER')
  assert.deepEqual(result.items[0].citations.map(c=>c.quote),['Lobby floor finish TBC',ref.text])
  for (const text of ['Lobby floor finish confirmed','Roof finish TBC','Lobby floor finish TBC superseded']) {
    assert.equal((await simulate([{...page,text},ref],offline)).items.length,0)
  }
  assert.equal((await simulate([page],offline)).items.length,0)
})
