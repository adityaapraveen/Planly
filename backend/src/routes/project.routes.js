import { siteChecks } from '../services/site-check.service.js'
import { projectScope } from '../services/project-scope.service.js'
import { projectCoordination } from '../services/coordination.service.js'
import { knowledgeRouter } from './knowledge.routes.js'
import { z } from 'zod'
import { contractorReview, saveContractorDrafts } from '../services/contractor-review.service.js'
import { asyncHandler } from '../middlewares/asyncHandler.js'
import express from 'express'
import { requireAuth } from '../middlewares/requireAuth.js'

import {
    createProjectController,
    updateProjectController,
    getProjectController,
    getProjectsController,
    deleteProjectController
} from '../controllers/project.controller.js'
import {
    askProjectQuestionController,
    getEvidenceIndexStatusController,
    getProjectChecksController,
    getProjectQuestionsController,
    searchProjectController,
    syncEvidenceIndexController,
    updateProjectCheckController
} from '../controllers/project-intelligence.controller.js'
import { questionRateLimit } from '../middlewares/rateLimits.js'

export const projectRouter = express.Router()

projectRouter.use(requireAuth)
projectRouter.use('/:projectId/knowledge', knowledgeRouter)

projectRouter
  .route('/')
  .post(createProjectController)
  .get(getProjectsController)

projectRouter
  .route('/:projectId')
  .get(getProjectController)
  .patch(updateProjectController)
  .delete(deleteProjectController)

projectRouter.get('/:projectId/search', searchProjectController)
projectRouter
  .route('/:projectId/evidence-index')
  .get(getEvidenceIndexStatusController)
  .post(questionRateLimit, syncEvidenceIndexController)
projectRouter
  .route('/:projectId/questions')
  .get(getProjectQuestionsController)
  .post(questionRateLimit, askProjectQuestionController)
projectRouter.get('/:projectId/checks', getProjectChecksController)
projectRouter.patch('/:projectId/checks/:checkKey', updateProjectCheckController)

const simulateContractor = asyncHandler(async (req,res) => {
  const run = req.method === 'POST'
  if (run) z.object({}).strict().parse(req.body ?? {})
  const data = await contractorReview({
    userId:req.user.id, projectId:z.string().uuid().parse(req.params.projectId), run
  })
  res.status(run ? 201 : 200).json({success:true,data})
})
projectRouter.route('/:projectId/contractor-review')
  .get(simulateContractor)
  .post(questionRateLimit,simulateContractor)

projectRouter.patch('/:projectId/contractor-review', asyncHandler(async (req,res) => {
  const input = z.object({
    id:z.string().uuid(), version:z.number().int().positive(),
    drafts:z.array(z.string().trim().min(1).max(1200)).min(1).max(12)
  }).strict().parse(req.body)
  const data = await saveContractorDrafts({
    userId:req.user.id, projectId:z.string().uuid().parse(req.params.projectId), ...input
  })
  res.json({success:true,data})
}))

projectRouter.get('/:projectId/coordination', asyncHandler(async (req,res) => {
  const data = await projectCoordination(req.user.id,z.string().uuid().parse(req.params.projectId))
  res.set('Cache-Control','private, no-store').json({success:true,data})
}))

const scopeHandler = asyncHandler(async (req,res) => {
  const data = await projectScope(req.user.id,z.string().uuid().parse(req.params.projectId),
    req.method === 'PUT' ? req.body ?? {} : undefined)
  res.set('Cache-Control','private, no-store').json({success:true,data})
})
projectRouter.route('/:projectId/scope').get(scopeHandler).put(scopeHandler)

const siteHandler = asyncHandler(async (req,res) => {
  const save=req.method==='POST'
  const data=await siteChecks(req.user.id,z.string().uuid().parse(req.params.projectId),save ? req.body ?? {} : undefined)
  res.set('Cache-Control','private, no-store').status(save ? 201 : 200).json({success:true,data})
})
projectRouter.route('/:projectId/site-checks').get(siteHandler).post(questionRateLimit,siteHandler)
