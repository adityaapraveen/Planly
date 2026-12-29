export default function RevisionVerification({ revision, preview = false }) {
  const report = revision?.verification
  if (!report) return null
  const request = revision.conversation?.at(-1)?.instruction
  const { outcomes, indirect, reopened, missed } = report
  const summary = missed ? 'Needs correction' : outcomes.some(item => item.status === 'Unverified')
    ? 'Review wording' : 'Requested changes verified'
  const content = (
    <>
      {request && request !== revision.edit && <p>Original request · {request}</p>}
      <ul>
        {outcomes.map(({ status, detail }, index) => (
          <li key={index}><b data-outcome={status}>{status}</b> · {detail}</li>
        ))}
        {indirect.length > 0 && (
          <li><b>Also changed</b> · {indirect.join(', ')}. Review these rooms for unintended effects.</li>
        )}
        {reopened.map(({ name, note }) => (
          <li key={name + note}><b data-outcome="Reopened">Reopened</b> · {name} · {note}</li>
        ))}
      </ul>
      {missed && <p role="alert">Cancel and adjust the request. Try one change at a time.</p>}
    </>
  )
  return preview ? (
    <section className="revision-check" aria-label="Revision verification">
      <strong>{summary}</strong>
      {content}
    </section>
  ) : (
    <details className="revision-check">
      <summary>Saved verification · {summary}{reopened.length > 0 && ' · ' + reopened.length + ' reopened'}</summary>
      {content}
    </details>
  )
}
