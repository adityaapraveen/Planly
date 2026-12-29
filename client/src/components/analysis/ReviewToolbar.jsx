import { FileText, ScanLine, Minus, Plus, Maximize } from 'lucide-react'

export function ReviewToolbar({ evidence, page, onPage, zoom, onZoom }) {
  if (!evidence.size) return null
  return (
    <div className="review-toolbar">
      <div role="group" className="review-pages" aria-label="Filter drawing and findings by page">
        {evidence.size > 1 && (
          <button type="button" aria-pressed={!page} onClick={() => onPage(null)}>
            All pages
          </button>
        )}
        {Array.from(evidence, ([number, item]) => (
          <button key={number} type="button" aria-pressed={page === number}
            onClick={() => onPage(number)} data-limited={item.limited}>
            {item.limited ? <FileText size={15} /> : <ScanLine size={15} />}
            <span>
              <strong>Page {number}{item.sheet && ' · ' + item.sheet}</strong>
              <small>{item.source}{item.truncated && ' · partial text'}</small>
            </span>
          </button>
        ))}
      </div>
      <div className="review-zoom" role="group" aria-label="Drawing zoom">
        <button type="button" aria-label="Zoom out" disabled={zoom <= 100} onClick={() => onZoom(zoom - 25)}>
          <Minus size={16} />
        </button>
        <output aria-label="Zoom level">{zoom}%</output>
        <button type="button" aria-label="Zoom in" disabled={zoom >= 300} onClick={() => onZoom(zoom + 25)}>
          <Plus size={16} />
        </button>
        <button type="button" aria-label="Fit to width" onClick={() => onZoom(100)}>
          <Maximize size={14} /> Fit
        </button>
      </div>
    </div>
  )
}
