import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { prisma } from '../config/prisma.js'
import { AppError } from '../utils/AppError.js'

const entrySchema = z.object({
  previousId: z.string().uuid().optional(),
  kind: z.enum(['STANDARD', 'DETAIL', 'CHECKLIST', 'PREFERENCE']),
  title: z.string().trim().min(2).max(100),
  citation: z.string().trim().min(2).max(180),
  content: z.string().trim().min(8).max(1000),
  approved: z.boolean()
}).strict()
const ids = z.array(z.string().uuid()).max(8)
const selectionSchema = z.object({ current: ids, selected: ids }).strict()

async function projectPins(userId, projectId) {
  const project = await prisma.project.findFirst({
    where:{id:projectId, userId}, select:{knowledgeIds:true}
  })
  if (!project) throw new AppError('Project not found',404)
  return project.knowledgeIds
}

export async function getLibrary(userId, projectId) {
  const selected = await projectPins(userId,projectId)
  const versions = await prisma.knowledgeVersion.findMany({
    where:{userId}, orderBy:[{createdAt:'desc'},{version:'desc'}]
  })
  return { versions, selected }
}

export async function publishVersion(user, projectId, body) {
  await projectPins(user.id,projectId)
  const {previousId,approved,...fields} = entrySchema.parse(body)
  if (approved !== (fields.kind !== 'PREFERENCE')) {
    throw new AppError('Approve requirements explicitly. Historical preferences cannot be approved.',400)
  }
  const previous = previousId && await prisma.knowledgeVersion.findFirst({
    where:{id:previousId,userId:user.id}
  })
  if (previousId && !previous) throw new AppError('Version not found',404)
  if (previous && previous.kind !== fields.kind) throw new AppError('Create a separate entry for a different type.',400)
  try {
    return await prisma.knowledgeVersion.create({data:{
      ...fields, userId:user.id, author:user.name,
      documentId:previous?.documentId ?? randomUUID(), version:(previous?.version ?? 0)+1
    }})
  } catch (err) {
    if (err.code === 'P2002') throw new AppError('A newer version already exists. Reload the library.',409)
    throw err
  }
}

async function approvedVersions(userId, selected) {
  if (!selected.length) return []
  const versions = await prisma.knowledgeVersion.findMany({
    where:{userId, id:{in:selected}, kind:{in:['STANDARD','DETAIL','CHECKLIST']}},
    orderBy:{id:'asc'}
  })
  if (new Set(versions.map(v => v.documentId)).size !== selected.length) {
    throw new AppError('Select one approved version per entry from your own library.',400)
  }
  return versions
}

export async function selectVersions(userId,projectId,body) {
  const {current,selected} = selectionSchema.parse(body)
  await projectPins(userId,projectId)
  await approvedVersions(userId,selected)
  const updated = await prisma.project.updateMany({
    where:{id:projectId,userId,knowledgeIds:{equals:current}},data:{knowledgeIds:selected}
  })
  if (!updated.count) throw new AppError('Project requirements changed. Reload before saving.',409)
  return {selected}
}

export async function projectRequirements(userId,projectId) {
  const versions = await approvedVersions(userId,await projectPins(userId,projectId))
  return versions.map(({id,kind,title,citation,content,version},i) => ({
    source:'K'+(i+1),kind:'Requirement',entryId:id,category:kind,title,citation,version,text:content
  }))
}
