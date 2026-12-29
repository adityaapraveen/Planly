import { z } from 'zod'
import { prisma } from '../config/prisma.js'
import { AppError } from '../utils/AppError.js'
import { verifyProject } from './project-intelligence.service.js'

const id = z.string().uuid()
const text = max => z.string().trim().min(1).max(max)
const round = z.number().int().min(0).max(999)
const minutes = z.number().int().min(0).max(600000)
const term = z.object({ id, name:text(120), source:text(250), allowance:round }).strict()
const entry = z.object({
  id, date:z.string().date(), request:text(350), source:text(250),
  termId:id.nullable(), round, work:z.string().trim().max(350),
  logged:minutes, invoiced:minutes, paid:minutes,
  decision:z.enum(['Pending','Included','Additional','Waived']),
  reason:z.string().trim().max(250)
}).strict().refine(e => e.logged >= e.invoiced && e.invoiced >= e.paid,
  'Paid hours cannot exceed invoiced hours, and invoiced hours cannot exceed logged hours.')
  .refine(e => !e.logged || e.work, 'Describe the recorded work.')
  .refine(e => e.decision === 'Pending' || e.reason, 'Include a reason for the decision.')

const unique = values => new Set(values).size === values.length
export const scopeInput = z.object({
  version:z.number().int().min(0).max(2147483646),
  terms:z.array(term).min(1).max(100),
  entries:z.array(entry).max(500)
}).strict().refine(({terms,entries}) =>
  unique(terms.map(t=>t.id)) && unique(terms.map(t=>t.name.toLowerCase())) &&
  unique(entries.map(e=>e.id)) && entries.every(e=>!e.termId || terms.some(t=>t.id===e.termId)),
  'Use unique deliverables and valid work references.')

export async function projectScope(userId, projectId, input) {
  await verifyProject({userId,projectId})
  if (input === undefined) {
    const row = await prisma.projectScope.findUnique({where:{projectId}})
    return row ? {version:row.version,...row.register} : {version:0,terms:[],entries:[]}
  }
  // Compare and write in one statement. The primary key also arbitrates two first saves.
  const {version,...register} = scopeInput.parse(input)
  const result = version === 0
    ? await prisma.projectScope.createMany({data:[{projectId,register}],skipDuplicates:true})
    : await prisma.projectScope.updateMany({
      where:{projectId,version},data:{register,version:{increment:1}}
    })
  if (!result.count) throw new AppError('This register changed elsewhere. Reload the page before saving again.',409)
  return {version:version+1,...register}
}
