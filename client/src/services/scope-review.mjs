// Entries use whole minutes. Revision numbers are explicit so two timesheets
// for round 2 never consume two separate revision allowances.
export function reviewScope({terms,entries}) {
  const byId = new Map(terms.map(t=>[t.id,t]))
  const rows = entries.map(entry=>{
    const term = byId.get(entry.termId)
    const flag = !term ? 'No contracted deliverable selected'
      : entry.round > term.allowance ? 'Revision '+entry.round+' exceeds '+term.allowance+' included'
      : ''
    const candidate = entry.decision === 'Additional' || (entry.decision === 'Pending' && !!flag)
    return {...entry,term,flag,candidate,unbilled:entry.logged-entry.invoiced,outstanding:entry.invoiced-entry.paid}
  })
  return rows.sort((a,b)=>b.date.localeCompare(a.date))
}

export const duration = minutes => Math.floor(minutes/60)+'h '+(minutes%60)+'m'

export function scopeReport(name,version,rows) {
  return [
    name+' · Scope review · Register v'+version,
    'Selected records: '+rows.length+' · '+new Date().toISOString(),
    'Based on entered sources and hours. Confirm terms and payment records before billing.',
    ...rows.map(r=>[
      r.date+' · '+r.request,
      'Request source: '+r.source,
      r.term ? r.term.name+' · '+r.term.source+' · '+r.term.allowance+' revisions included' : 'Unlisted deliverable',
      'Round '+r.round+' · '+(r.flag || 'Within recorded allowance'),
      r.work || 'No work recorded',
      'Logged '+duration(r.logged)+' · Invoiced '+duration(r.invoiced)+' · Paid '+duration(r.paid),
      'Unbilled '+duration(r.unbilled)+' · Invoiced and unpaid '+duration(r.outstanding),
      'Review: '+r.decision+(r.reason?' · '+r.reason:'')
    ].join('\n'))
  ].join('\n\n')
}
