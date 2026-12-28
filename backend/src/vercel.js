import express from 'express'
import helmet from 'helmet'
import { buildFloorPlan, parsePlanPrompt, floorPlanDxf } from '../../shared/floor-plan.mjs'
import { planQualityReport } from '../../shared/plan-quality.mjs'
import { apiRateLimit } from './middlewares/rateLimits.js'

// Keep stateless drawing tools available even in previews without production secrets.
const api = express()
api.disable('x-powered-by')
api.set('trust proxy', 1)
api.use(helmet())
api.use((req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store')
  next()
})
const studio = express.Router()
studio.use(apiRateLimit, express.json({ limit: '12kb' }))
studio.post(['/preview', '/drawing.dxf'], (req, res) => {
  try {
    const plan = buildFloorPlan(parsePlanPrompt(req.body?.prompt))
    if (req.path === '/drawing.dxf') {
      return res
        .attachment('planly-concept.dxf')
        .type('application/dxf')
        .send(floorPlanDxf(plan, { version: 'R2000', units: 'mm' }))
    }
    res.json({
      success: true,
      data: { plan, quality: planQualityReport(plan), mode: 'Constrained template' },
    })
  } catch (error) {
    res.status(422).json({ success: false, message: error.message })
  }
})
api.use('/api/studio', studio)
api.use('/api/studio', (err, req, res, next) => {
  if (res.headersSent) return next(err)
  res
    .status(err.status === 413 ? 413 : 400)
    .json({ success: false, message: 'Send a JSON body with a short prompt.' })
})

if (process.env.DATABASE_URL) {
  const { app } = await import('./app.js')
  api.use(app)
} else {
  api.get(['/api/health', '/api/v1/health'], (req, res) => res.json({ status: 'ok', mode: 'stateless' }))
  api.get('/api/v1/health/ready', (req, res) => res.status(503).json({ status: 'database_unconfigured' }))
  api.use((req, res) =>
    res
      .status(503)
      .json({
        success: false,
        message: 'Account storage is not connected. Use Plan Studio in this browser.',
      }),
  )
}
export default api
