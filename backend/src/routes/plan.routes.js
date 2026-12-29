import { randomUUID } from 'node:crypto'
import { evidenceLink, recordDecision } from '../../../shared/plan-decisions.mjs'
import express from 'express'
import { z } from 'zod'
import { requireAuth } from '../middlewares/requireAuth.js'
import { asyncHandler } from '../middlewares/asyncHandler.js'
import { questionRateLimit } from '../middlewares/rateLimits.js'
import { AppError } from '../utils/AppError.js'
import { prisma } from '../config/prisma.js'
import { enqueuePlan, expireInterruptedPlans } from '../services/plan-job.service.js'
import { generateAIResponse } from '../services/ai/ai.service.js'
import { interpretEdit, revise } from '../services/plan-revision.service.js'
import { changeRule, reviewChecks, ruleLabel } from '../../../shared/plan-checks.mjs'
import { buildFloorPlan, parsePlanPrompt } from '../../../shared/floor-plan.mjs'
import { planQualityReport } from '../../../shared/plan-quality.mjs'
export { requirementsSchema } from '../services/plan-generation.service.js'

export const planRouter = express.Router()
planRouter.use(requireAuth)
const requestSchema = z.object({ prompt: z.string().trim().min(8).max(2000) }).strict()
const idSchema = z.string().uuid()
const editSchema = z.object({
  edit: z.string().trim().min(1).max(500),
  selection: z.string().max(80).nullish(),
  scope: z.enum(['all','floor-1','floor-2','floor-3']).default('all')
}).strict()

async function revisionSource(req) {
  const record = await prisma.generatedPlan.findFirst({
    where: {id:idSchema.parse(req.params.id), userId:req.user.id, status:'COMPLETED'}
  })
  if (!record?.result?.plan) throw new AppError('Completed plan not found.',404)
  return record
}

planRouter.post('/:id/interpret', questionRateLimit, asyncHandler(async (req,res)=>{
  const input = editSchema.parse(req.body)
  const parent = await revisionSource(req)
  const edit = await interpretEdit(parent.result,input,generateAIResponse)
  res.json({success:true,data:{edit}})
}))

const noteSchema = z.object({
  rationale: z.string().trim().min(1).max(600).optional(),
  evidence: z.string().trim().max(1000).refine(value => Boolean(evidenceLink(value)), 'Use an HTTPS link without credentials.').optional()
}).strict().optional()

const revisionSchema = z.union([
  editSchema.extend({ note: noteSchema, instruction: z.string().trim().min(1).max(500).optional() }),
  z.object({
    note: noteSchema,
    rule: z.object({
      kind: z.enum(['min','max','position']),
      roomId: z.string().min(1).max(80).optional(),
      value: z.number().optional(),
      remove: z.boolean().optional()
    }).strict()
  }).strict()
])

planRouter.post('/:id/revisions', asyncHandler(async (req,res)=>{
  const input = revisionSchema.parse(req.body)
  const parent = await revisionSource(req)
  // Replay the command on the stored plan. Browser coordinates are never trusted.
  let revision
  if (input.rule) {
    try { revision = changeRule(parent.result, input.rule) }
    catch (error) { throw new AppError(error.message, 422) }
  } else {
    revision = revise(parent.result, input)
    if (revision.verification.missed) throw new AppError('The final layout misses a requested change. Revise the command before saving.', 422)
    const conflict = reviewChecks(parent.result.rules, parent.result.plan, revision.plan).find(c => c.blocked)
    if (conflict) throw new AppError('Resolve the design check first — ' + ruleLabel(conflict.rule), 422)
  }
  const id = randomUUID()
  const createdAt = new Date()
  const result = recordDecision(parent.result, revision, {
    id, parentId:parent.id, approvedAt:createdAt.toISOString(),
    actor:{ id:req.user.id, name:req.user.name }, note:input.note, rule:input.rule
  })
  const record = await prisma.generatedPlan.create({data:{
    id, createdAt, userId:req.user.id, title:result.edit.slice(0,80), prompt:parent.prompt,
    mode:'revision', status:'COMPLETED', result
  }})
  res.status(201).json({success:true,data:{record}})
}))
planRouter.post('/generate', questionRateLimit, asyncHandler(async (req, res) => {
  const { prompt } = requestSchema.parse(req.body)
  const job = await enqueuePlan(req.user.id, prompt)
  res.status(202).json({ success: true, data: { job } })
}))
planRouter.post('/local', asyncHandler(async (req, res) => {
  const { prompt } = requestSchema.parse(req.body)
  let plan
  try { plan = buildFloorPlan(parsePlanPrompt(prompt)) } catch (error) { throw new AppError(error.message, 422) }
  const result = { plan, quality: planQualityReport(plan), mode: 'Local constrained template' }
  const record = await prisma.generatedPlan.create({ data: { userId: req.user.id, title: prompt.slice(0, 80), prompt, mode: 'local', status: 'COMPLETED', result } })
  res.status(201).json({ success: true, data: { record } })
}))
planRouter.get('/', asyncHandler(async (req, res) => {
  await expireInterruptedPlans(req.user.id)
  const cursor = req.query.cursor ? idSchema.parse(req.query.cursor) : undefined
  if (cursor && !await prisma.generatedPlan.findFirst({ where: { id: cursor, userId: req.user.id }, select: { id: true } })) throw new AppError('Plan not found', 404)
  const records = await prisma.generatedPlan.findMany({ where: { userId: req.user.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 11, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), select: { id: true, title: true, prompt: true, mode: true, status: true, starred: true, createdAt: true, error: true } })
  res.json({ success: true, data: { records: records.slice(0, 10), nextCursor: records.length > 10 ? records[9].id : null } })
}))
planRouter.get('/:id', asyncHandler(async (req, res) => {
  await expireInterruptedPlans(req.user.id)
  const record = await prisma.generatedPlan.findFirst({ where: { id: idSchema.parse(req.params.id), userId: req.user.id } })
  if (!record) throw new AppError('Plan not found', 404)
  res.json({ success: true, data: { record } })
}))
planRouter.patch('/:id', asyncHandler(async (req, res) => {
  const data = z.object({ title: z.string().trim().min(1).max(100).optional(), starred: z.boolean().optional() }).strict().refine(value => Object.keys(value).length > 0).parse(req.body)
  const changed = await prisma.generatedPlan.updateMany({ where: { id: idSchema.parse(req.params.id), userId: req.user.id }, data })
  if (!changed.count) throw new AppError('Plan not found', 404)
  res.json({ success: true })
}))
