import { prisma } from '../config/prisma.js'
import { AppError } from '../utils/AppError.js'
import { generatePlanFromPrompt } from './plan-generation.service.js'
import { waitUntil } from '@vercel/functions'

export async function expireInterruptedPlans(userId) {
  if (process.env.VERCEL !== '1') return
  await prisma.generatedPlan.updateMany({
    where: { userId, status: { in: ['PENDING','PROCESSING'] }, updatedAt: { lt: new Date(Date.now() - 330000) } },
    data: { status:'FAILED', error:'The server timed out. Generate again to retry.' }
  })
}

const queue = [], active = new Set()
function pump() {
  while (queue.length && active.size < 2) {
    const id = queue.shift()
    const work = runPlanJob(id).catch(() => console.error(JSON.stringify({ event: 'plan_job_storage_error', planId: id }))).finally(() => { active.delete(work); pump() })
    active.add(work)
  }
}
export async function runPlanJob(id, generate = generatePlanFromPrompt) {
  const claimed = await prisma.generatedPlan.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'PROCESSING' } })
  if (!claimed.count) return
  const job = await prisma.generatedPlan.findUnique({ where: { id } })
  try {
    const result = await generate(job.prompt)
    await prisma.generatedPlan.update({ where: { id }, data: { status: 'COMPLETED', result, error: null } })
  } catch (error) {
    await prisma.generatedPlan.update({ where: { id }, data: { status: 'FAILED', error: error instanceof AppError ? error.message.slice(0, 1000) : 'Generation failed. Please try again.' } })
  }
}
export async function enqueuePlan(userId, prompt) {
  await expireInterruptedPlans(userId)
  const job = await prisma.$transaction(async tx => {
    // Serialize admission per account so concurrent requests cannot bypass quotas.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${userId}))`
    const pending = await tx.generatedPlan.count({ where: { userId, status: { in: ['PENDING', 'PROCESSING'] } } })
    if (pending) throw new AppError('You already have a plan generating. Wait for it to finish.', 429)
    const since = new Date(); since.setUTCHours(0, 0, 0, 0)
    const today = await tx.generatedPlan.count({ where: { userId, mode: 'ai', createdAt: { gte: since } } })
    if (today >= 10) throw new AppError('Daily AI plan limit reached (10 attempts per UTC day).', 429)
    return tx.generatedPlan.create({ data: { userId, prompt, title: prompt.slice(0, 80), mode: 'ai' } })
  })
  if (process.env.VERCEL === '1') {
    waitUntil(runPlanJob(job.id).catch(() => console.error('Failed to persist plan job', job.id)))
  } else {
    queue.push(job.id); setImmediate(pump)
  }
  return job
}
export async function recoverPlanJobs() {
  // Avoid automatically charging another provider call after an interrupted run.
  await prisma.generatedPlan.updateMany({ where: { status: 'PROCESSING' }, data: { status: 'FAILED', error: 'Generation was interrupted by a server restart. Please generate again.' } })
  const pending = await prisma.generatedPlan.findMany({ where: { status: 'PENDING' }, select: { id: true }, orderBy: { createdAt: 'asc' } })
  queue.push(...pending.map(job => job.id)); pump()
}
export async function waitForPlanJobs() { await Promise.allSettled([...active]) }
