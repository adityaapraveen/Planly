import express from 'express'
import { prisma } from '../config/prisma.js'

export const healthRouter = express.Router()

healthRouter.get('/', (req, res) => {
    res.status(200).json({
        status: "ok",
        uptime: process.uptime(),
        timestamp: new Date().toISOString()
    })
})
healthRouter.get('/ready', async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`
        await prisma.generatedPlan.findFirst({ select: { id: true } })
        res.json({ status: 'ready' })
    } catch {
        res.status(503).json({ status: 'not_ready' })
    }
})

// used for server health checks, docker health checks, loadbalancers
