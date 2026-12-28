// Keep retries within one OpenRouter request and the function's existing timeout.
export const visionRouting = (primary, hosted) => {
    if (!hosted) return { model: primary }

    const models = [...new Set([
        primary,
        'google/gemma-4-26b-a4b-it:free',
        'google/gemma-4-31b-it:free'
    ])]
    if (models.some((model) => !model.endsWith(':free'))) {
        throw new Error('Hosted vision requires free models')
    }
    return { models }
}

export const validateOpenRouterModelPolicy = ({ models, requireFree }) => {
    const activeModels = models.filter((entry) => entry && entry.model)
    const violations = []

    if (requireFree && new Set(activeModels.map(({ model }) => model)).size !== activeModels.length) {
        violations.push({
            field: 'AI_PROVIDER',
            message: 'Generation, embedding, and reranking must use distinct model identifiers'
        })
    }

    if (requireFree) {
        for (const { field, model } of activeModels) {
            if (!model.endsWith(':free')) {
                violations.push({
                    field,
                    message: `${field} must use an OpenRouter :free model while AI_REQUIRE_FREE_MODELS=true`
                })
            }
        }
    }

    return violations
}
