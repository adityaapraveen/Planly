import { apiFetch } from './api'

export async function getProjects() {
  return apiFetch('/api/projects')
}

export async function getProject(projectId) {
  return apiFetch(`/api/projects/${projectId}`)
}

export async function createProject({ name, description }) {
  return apiFetch('/api/projects', {
    method: 'POST',
    body: { name, description },
  })
}

export async function updateProject(projectId, { name, description }) {
  return apiFetch(`/api/projects/${projectId}`, {
    method: 'PATCH',
    body: { name, description },
  })
}

export async function deleteProject(projectId) {
  return apiFetch(`/api/projects/${projectId}`, {
    method: 'DELETE',
  })
}

export async function searchProjectEvidence(projectId, query) {
  const params = new URLSearchParams({ q: query })
  return apiFetch(`/api/projects/${projectId}/search?${params.toString()}`)
}

export async function askProjectQuestion(projectId, question) {
  return apiFetch(`/api/projects/${projectId}/questions`, {
    method: 'POST',
    body: { question },
  })
}

export async function getProjectQuestions(projectId) {
  return apiFetch(`/api/projects/${projectId}/questions`)
}

export async function getEvidenceIndexStatus(projectId) {
  return apiFetch(`/api/projects/${projectId}/evidence-index`)
}

export async function syncEvidenceIndex(projectId) {
  return apiFetch(`/api/projects/${projectId}/evidence-index`, {
    method: 'POST',
  })
}

export async function getProjectChecks(projectId) {
  return apiFetch(`/api/projects/${projectId}/checks`)
}

export async function updateProjectCheck(projectId, checkKey, changes) {
  return apiFetch(`/api/projects/${projectId}/checks/${checkKey}`, {
    method: 'PATCH',
    body: changes,
  })
}

export function contractorReview(projectId, method = 'GET', body) {
  return apiFetch('/api/projects/' + projectId + '/contractor-review', { method, body })
}

export function getCoordination(projectId, signal) {
  return apiFetch('/api/projects/' + projectId + '/coordination', {signal})
}

export function scopeRegister(projectId, body) {
  return apiFetch('/api/projects/' + projectId + '/scope', {method:body ? 'PUT' : 'GET', body})
}

export async function siteChecks(projectId, body) {
  const send = () => apiFetch('/api/projects/' + projectId + '/site-checks', {method:body ? 'POST' : 'GET', body})
  try {
    return await send()
  } catch (error) {
    // One retry only for a keyed write with a lost response or transient gateway error.
    if (!body?.requestId || !(error instanceof TypeError || [502,503,504].includes(error.status))) throw error
    await new Promise(resolve=>setTimeout(resolve,600))
    return send()
  }
}
