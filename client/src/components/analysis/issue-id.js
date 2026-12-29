export function getIssueStableId(issue, index) {
  return issue.id || issue.localId || `${issue.page || 1}-${index}`
}
