import { z } from 'zod'
import { assessSite } from '../../../shared/site-check.mjs'
import { prisma } from '../config/prisma.js'
import { AppError } from '../utils/AppError.js'
import { verifyProject } from './project-intelligence.service.js'

const fraction = z.number().min(0).max(1)
const point = z.tuple([fraction,fraction])
const dimension = z.number().int().positive().max(50000)
const input = z.object({
  sheet:z.string().nullable(), revision:z.string().nullable(),
  pageId:z.string().uuid(), date:z.string().date(), approval:z.string().trim().min(1).max(200),
  confirmed:z.literal(true), reference:z.string().trim().min(1).max(200),
  digest:z.string().regex(/^[a-f0-9]{64}$/), width:dimension, height:dimension,
  threshold:z.number().min(1).max(500),
  pairs:z.array(z.object({drawing:point,photo:point}).strict()).min(7).max(26)
}).strict()

const source = {
  pageNumber:true, sheet:{select:{sheetNumber:true,revision:true}},
  drawing:{select:{id:true,fileName:true,status:true,revisions:{select:{id:true},take:1}}}
}

export async function siteChecks(userId,projectId,body) {
  await verifyProject({userId,projectId})
  const drawing={projectId,project:{userId}}
  if (body===undefined) {
    const rows=await prisma.siteCheck.findMany({
      where:{page:{drawing}},include:{page:{select:source}},orderBy:{createdAt:'desc'},take:51
    })
    return {more:rows.length>50,checks:rows.slice(0,50).map(({id,createdAt,page,evidence})=>({
      id,createdAt,evidence,
      stale:page.drawing.revisions.length>0 || page.drawing.status!=='COMPLETED' ||
        (page.sheet?.sheetNumber ?? null)!==evidence.sheet || (page.sheet?.revision ?? null)!==evidence.revision
    }))}
  }
  const data=input.parse(body)
  if (data.date>new Date(Date.now()+14*3600000).toISOString().slice(0,10))
    throw new AppError('The capture date cannot be in the future.',400)
  const page=await prisma.drawingPage.findFirst({where:{id:data.pageId,drawing},select:source})
  if (!page) throw new AppError('Drawing page not found',404)
  if (page.drawing.status!=='COMPLETED' || page.drawing.revisions.length)
    throw new AppError('Check the latest completed revision before saving.',409)
  if ((page.sheet?.sheetNumber ?? null)!==data.sheet || (page.sheet?.revision ?? null)!==data.revision)
    throw new AppError('The drawing metadata changed. Reopen the drawing and confirm the revision.',409)
  let result
  try { result=assessSite(data) }
  catch (error) { throw new AppError(error.message,400) }
  const evidence={...data,version:1,drawingId:page.drawing.id,fileName:page.drawing.fileName,
    pageNumber:page.pageNumber,sheet:page.sheet?.sheetNumber ?? null,revision:page.sheet?.revision ?? null,
    residual:result.residual,findings:result.findings}
  const saved=await prisma.siteCheck.create({data:{pageId:data.pageId,evidence}})
  return {check:{id:saved.id,createdAt:saved.createdAt,evidence,stale:false}}
}
