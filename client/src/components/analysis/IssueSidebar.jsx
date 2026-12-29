import { useMemo } from 'react'
import { Download, Search } from 'lucide-react'
import { IssueCard } from './IssueCard'
import { getIssueStableId } from './issue-id'

export function IssueSidebar({
  issues,
  evidence,
  visibleIssues,
  filters,
  onFilter,
  selectedIssueId,
  onSelectIssue,
  onStatusChange,
  onCopyLink,
  onExport,
}) {
  const { query, severity, statusFilter } = filters

  const counts = useMemo(() => ({
    high: issues.filter((issue) => String(issue.severity || '').toLowerCase() === 'high').length,
    active: issues.filter((issue) => ['OPEN', 'ACKNOWLEDGED'].includes(issue.status || 'OPEN')).length,
    decided: issues.filter((issue) => ['RESOLVED', 'DISMISSED'].includes(issue.status)).length,
  }), [issues])

  return (
    <aside className="issue-sidebar" aria-label="Prioritized finding review queue">
      <div className="issue-sidebar-header">
        <div className="issue-sidebar-title-row">
          <div>
            <h3>Review queue</h3>
            <p>{counts.active} active · {counts.high} high risk · {counts.decided} decided</p>
          </div>
          <button type="button" className="finding-export" onClick={() => onExport(visibleIssues.map(item => item.issue))}
            disabled={!visibleIssues.length} title="Export visible findings with evidence and decisions">
            <Download size={13} /> CSV ({visibleIssues.length})
          </button>
        </div>
        <div className="queue-tools">
          <label className="finding-search">
            <Search size={14} />
            <span className="sr-only">Search findings</span>
            <input value={query} onChange={(event) => onFilter({ query: event.target.value })} placeholder="Search findings…" />
          </label>
          <select aria-label="Filter by severity" value={severity} onChange={event => onFilter({ severity: event.target.value })}>
            <option value="ALL">All levels</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
        <div className="finding-filter-group" aria-label="Filter findings by decision state">
          {[
            ['ACTIVE', `Active ${counts.active}`],
            ['DECIDED', `Decided ${counts.decided}`],
            ['ALL', `All ${issues.length}`],
          ].map(([value, label]) => (
            <button
              type="button"
              key={value}
              className={statusFilter === value ? 'active' : ''}
              aria-pressed={statusFilter === value}
              onClick={() => onFilter({ statusFilter: value })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="issue-list">
        {visibleIssues.length === 0 ? (
          <div className="issue-empty">
            {issues.length ? (
              <>
                <p>No findings match these filters.</p>
                <button type="button" className="finding-export" onClick={() => {
                  onFilter({ severity: 'ALL', query: '', statusFilter: 'ALL' })
                }}>Show all findings</button>
              </>
            ) : 'No findings for this selection.'}
          </div>
        ) : (
          visibleIssues.map(({ issue, index }) => {
            const id = getIssueStableId(issue, index)
            return (
              <IssueCard
                key={id}
                issue={issue}
                evidence={evidence.get(issue.page)}
                index={index}
                selected={selectedIssueId === id}
                onClick={onSelectIssue}
                onStatusChange={onStatusChange}
                onCopyLink={onCopyLink}
              />
            )
          })
        )}
      </div>
    </aside>
  )
}
