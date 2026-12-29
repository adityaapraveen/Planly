import { useMemo } from 'react'
import { smallerResize } from '../../../../shared/plan-impact.mjs'

function signed(value) {
  return (value > 0 ? '+' : '') + value
}

export default function DesignImpact({ result, pending, impact, regression, onPreview, onLocate }) {
  const alternative = useMemo(
    () => regression ? smallerResize(result, pending) : null,
    [regression, result, pending],
  )
  return (
    <section className="design-impact" aria-label="Design impact">
      <header>
        <strong>Design impact · {impact.rooms.length} affected</strong>
        <span>Review notes {impact.before} → {impact.after}</span>
      </header>
      {impact.rooms.map(room => (
        <div className="impact-room" key={room.id}>
          <button type="button" onClick={() => onLocate(room)} aria-label={'Locate ' + room.name + ' in 2D'}>
            <span>
              <strong>{room.priorName !== room.name && room.priorName + ' → '}{room.name}</strong>
              <small>{room.floor}{room.lock && ' · ' + room.lock}
                {room.moved && ' · Position changed'}
                {room.depthChange !== 0 && ' · Depth ' + signed(room.depthChange) + ' mm'}
              </small>
            </span>
            <span>
              {room.from.toFixed(2)} → {room.to.toFixed(2)} m²
              <small>{room.delta ? signed(room.delta) + ' m²' : 'Same area'}</small>
            </span>
          </button>
          {room.added.map(note => <p key={note}>New · {note}</p>)}
          {room.resolved.map(note => <p key={note}>Resolved · {note}</p>)}
        </div>
      ))}
      <p className="hint">Select a room to see its proposed layout in 2D. Dashed outlines show previous footprints.</p>
      {regression && (
        <div className="impact-alternative" role="status">
          {alternative ? (
            <>
              <strong>Smaller change available</strong>
              <p>This option avoids making any saved check worse. Review the new layout before applying.</p>
              <button className="soft" onClick={() => onPreview(alternative)}>Preview {alternative.edit}</button>
            </>
          ) : (
            <p>Saved checks block this change. Cancel and try a different room or adjust one partition at a time.</p>
          )}
        </div>
      )}
    </section>
  )
}
