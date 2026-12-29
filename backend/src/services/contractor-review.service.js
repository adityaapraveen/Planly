import { createHash } from 'node:crypto'
import { prisma } from '../config/prisma.js'
import { AppError } from '../utils/AppError.js'
import { generateAIResponse } from './ai/ai.service.js'
import { assertWithinQuestionLimit, verifyProject } from './project-intelligence.service.js'
import { projectRequirements } from './firm-knowledge.service.js'
import { buildSources, simulate } from './contractor-review.js'

const pageLimit = 24

async function evidence(projectId,userId) {
  const drawing = { projectId, status:'COMPLETED', revisions:{none:{status:'COMPLETED'}} }
  const [pages, total] = await Promise.all([
    prisma.drawingPage.findMany({
      where:{ drawing }, take:pageLimit,
      orderBy:[{drawing:{createdAt:'desc'}},{drawingId:'asc'},{pageNumber:'asc'},{id:'asc'}],
      select:{
        pageNumber:true, drawingId:true, drawing:{select:{fileName:true}},
        nativeText:true, nativeExtractionStatus:true, ocrText:true, ocrStatus:true, sheet:{select:{sheetNumber:true}},
        sheetReferences:{orderBy:{id:'asc'},take:20,select:{label:true,targetSheetNumber:true,resolutionStatus:true}}
      }
    }),
    prisma.drawingPage.count({where:{drawing}})
  ])
  const analyses = await prisma.analysis.findMany({
    where:{drawingId:{in:[...new Set(pages.map(p=>p.drawingId))]}, status:'COMPLETED'},
    orderBy:[{createdAt:'desc'},{id:'asc'}], distinct:['drawingId','reviewMode'],
    select:{drawingId:true, reviewMode:true, issues:{
      where:{status:{in:['OPEN','ACKNOWLEDGED']}}, orderBy:{id:'asc'}, take:40,
      select:{page:true,title:true,explanation:true}
    }}
  })
  const input = pages.map(page => ({
    ...page, issues:analyses.filter(a=>a.drawingId===page.drawingId)
      .flatMap(a=>a.issues.filter(issue=>issue.page===page.pageNumber))
  }))
  const {sources,truncated} = buildSources(input)
  const coverage = {
    total, reviewed:new Set(sources.map(s => s.drawingId + ':' + s.pageNumber)).size,
    truncated:truncated || pages.some(p=>p.sheetReferences.length===20) || analyses.some(a=>a.issues.length===40)
  }
  // Keep the original fingerprint for projects without selected standards.
  if (sources.length) sources.push(...await projectRequirements(userId,projectId))
  const sourceHash = createHash('sha256').update(JSON.stringify({sources,coverage})).digest('hex')
  return {sources,coverage,sourceHash}
}

export async function contractorReview({userId,projectId,run}) {
  await verifyProject({userId,projectId})
  if (!run) {
    const last = await prisma.contractorReview.findFirst({where:{projectId},orderBy:{createdAt:'desc'}})
    if (!last) return {review:null}
    const {sourceHash} = await evidence(projectId,userId)
    if (sourceHash !== last.sourceHash) return {review:null,stale:true}
    return {review:last}
  }
  await assertWithinQuestionLimit(userId)
  const {sources,coverage,sourceHash} = await evidence(projectId,userId)
  if (!sources.length) throw new AppError('Analyse a drawing with readable text, references or findings first.',422)
  const result = await simulate(sources,generateAIResponse)
  // A PDF can be replaced or a finding resolved while the provider responds.
  if ((await evidence(projectId,userId)).sourceHash !== sourceHash) {
    throw new AppError('Drawing evidence changed during review. Run the simulator again.',409)
  }
  const requirements = sources.filter(s => s.kind === 'Requirement').map(({entryId,title,citation,version}) => ({
    entryId,title,citation,version,cited:result.items.some(i => i.citations.some(c => c.entryId === entryId))
  }))
  const review = await prisma.contractorReview.create({data:{projectId,sourceHash,report:{...result,coverage,requirements,version:1}}})
  return {review}
}

export async function saveContractorDrafts({userId,projectId,id,version,drafts}) {
  const {review} = await contractorReview({userId,projectId,run:false})
  if (!review || review.id !== id) throw new AppError('The drawing set or review changed. Reload before editing.',409)
  const report = review.report
  const unresolved = report.items.filter(item=>item.status !== 'ANSWERED')
  if (drafts.length !== unresolved.length) throw new AppError('Draft count does not match the review.',400)
  const next = {...report, drafts, version:version+1}
  const updated = await prisma.contractorReview.updateMany({
    where:{id,projectId,report:{path:['version'],equals:version}},
    data:{report:next}
  })
  if (!updated.count) throw new AppError('Another edit was saved. Download your draft before reloading.',409)
  return {review:{...review,report:next}}
}
