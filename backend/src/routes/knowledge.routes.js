import { Router } from 'express'
import { z } from 'zod'
import { asyncHandler } from '../middlewares/asyncHandler.js'
import { getLibrary, publishVersion, selectVersions } from '../services/firm-knowledge.service.js'

export const knowledgeRouter = Router({mergeParams:true})
knowledgeRouter.use((req,res,next) => {
  res.set('Cache-Control','private, no-store')
  z.string().uuid().parse(req.params.projectId)
  next()
})
knowledgeRouter.get('/', asyncHandler(async (req,res) => {
  const data = await getLibrary(req.user.id,req.params.projectId)
  res.json({success:true,data})
}))
knowledgeRouter.post('/', asyncHandler(async (req,res) => {
  const version = await publishVersion(req.user,req.params.projectId,req.body)
  res.status(201).json({success:true,data:{version}})
}))
knowledgeRouter.patch('/', asyncHandler(async (req,res) => {
  const data = await selectVersions(req.user.id,req.params.projectId,req.body)
  res.json({success:true,data})
}))
