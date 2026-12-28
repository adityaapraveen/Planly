const normalizeCode = (value) => {
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    return 'ANALYSIS_FAILED'
}

const failureMessage = (error) => {
    const status = Number(error?.status ?? error?.code)
    if (status === 429) return 'The AI review limit was reached. Wait a few minutes and retry this drawing.'
    if ([502, 503, 504].includes(status)) {
        return 'AI drawing review is temporarily unavailable. Your PDF is saved. Retry the review later.'
    }
    if (process.env.VERCEL === '1' && !error?.isOperational) {
        return 'The review could not finish. Your PDF is saved. Retry later or try a smaller drawing.'
    }
    return String(error?.message || 'Analysis failed').slice(0, 2000)
}

export const analysisFailureData = (error, durationMs) => ({
    status: 'FAILED',
    errorCode: normalizeCode(error?.code ?? error?.status).slice(0, 120),
    errorMessage: failureMessage(error),
    durationMs,
    completedAt: new Date()
})
