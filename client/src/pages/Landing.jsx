import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import {
  ArrowRight,
  Box,
  DraftingCompass,
  FileDiff,
  ScanSearch,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { buildFloorPlan, parsePlanPrompt } from '../../../shared/floor-plan.mjs'
import { useAuth } from '../hooks/useAuth'
import './Landing.css'

const hosted = import.meta.env.VITE_BACKEND_AVAILABLE === 'false'
const home = buildFloorPlan(parsePlanPrompt('2 bedrooms, 1 bathroom on a 12 x 15 m plot'))
const features = [
  [
    SlidersHorizontal,
    'Move a wall',
    'Ask to grow the living room by 30 cm. See which room gives up space, lock what matters and save the change as a revision.',
  ],
  [
    ShieldCheck,
    'Review the layout',
    'Look for tight rooms, blocked door swings and awkward proportions. Preview a new distribution before moving partitions.',
  ],
  [
    FileDiff,
    'Check the handoff',
    'Compare door tags with a DXF, check widths against a CSV schedule or see which rooms moved since a saved Planly revision.',
  ],
]

// Draw the actual sample as a lightweight vector study. The full orbit viewer loads in Studio.
function SampleHouse() {
  const [axon, setAxon] = useState(true)
  const { x, y, width, height } = home.building
  const path = (layer) =>
    home.lines
      .filter((l) => l.layer === layer)
      .map(({ x1, y1, x2, y2 }) => `M${x1} ${y1}L${x2} ${y2}`)
      .join(' ')
  const walls = path('WALLS')
  const center = 'translate(' + (-x - width / 2) + ' ' + (-y - height / 2) + ')'
  return (
    <section className="house-window" aria-label="Sample drawing">
      <div className="house-title">
        <span className="window-lights" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <strong>Garden House</strong>
        <div className="house-switch">
          <button aria-label="Show floor plan" aria-pressed={!axon} onClick={() => setAxon(false)}>
            <DraftingCompass size={16} />
            2D
          </button>
          <button aria-label="Show isometric drawing" aria-pressed={axon} onClick={() => setAxon(true)}>
            <Box size={16} />
            3D
          </button>
        </div>
      </div>
      <svg
        className="house-study"
        viewBox="-10 -6.5 20 13"
        role="img"
        aria-label="Two-bedroom concept with an entrance hall, living room, dining room and kitchen"
      >
        <defs>
          <linearGradient id="ink" x1="0" y1="0" x2="1" y2=".4">
            <stop stopColor="#35587e" />
            <stop offset="1" stopColor="#122d55" />
          </linearGradient>
          <linearGradient id="slab" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#f3fcff" />
            <stop offset="1" stopColor="#c7e0fa" />
          </linearGradient>
        </defs>
        <g transform={axon ? 'matrix(.86 .51 .86 -.51 0 .28)' : 'scale(1 -1)'}>
          <g transform={center}>
            <rect
              x={x - 0.26}
              y={y - 0.26}
              width={width + 0.52}
              height={height + 0.52}
              fill="url(#slab)"
              stroke="#97b1ce"
              strokeWidth=".035"
            />
            {home.rooms.map((r) => (
              <rect
                key={r.id}
                x={r.x}
                y={r.y}
                width={r.width}
                height={r.height}
                fill={
                  /Bedroom/.test(r.name) ? '#ffedda' : /Bathroom|Kitchen/.test(r.name) ? '#c4ece7' : '#fffdf9'
                }
              />
            ))}
            <g strokeWidth=".035" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path d={path('FURNITURE')} fill="#fff" stroke="#718fae" />
              <path d={path('DOORS')} stroke="#6284a6" strokeWidth=".043" />
              <path d={path('WINDOWS')} stroke="#138bed" strokeWidth=".085" />
              {axon &&
                Array.from({ length: 12 }, (_, i) => (
                  <path
                    key={i}
                    d={walls}
                    transform={'translate(' + -0.038 * i + ' ' + 0.038 * i + ')'}
                    stroke="url(#ink)"
                    strokeWidth=".11"
                  />
                ))}
              <path
                d={walls}
                transform={axon ? 'translate(-.456 .456)' : undefined}
                stroke={axon ? '#87b2df' : '#24496e'}
                strokeWidth=".09"
              />
            </g>
            {!axon &&
              home.rooms.map((r) => (
                <text
                  key={r.id}
                  x={r.x + r.width / 2}
                  y={-r.y - 0.48}
                  transform="scale(1 -1)"
                  textAnchor="middle"
                  fontSize=".36"
                  fill="#28496b"
                >
                  {r.name}
                </text>
              ))}
          </g>
        </g>
      </svg>
      <div className="house-caption">
        <span>12 × 15 m plot</span>
        <span>2 bedrooms</span>
        <span>1 bathroom</span>
      </div>
    </section>
  )
}

export function Landing() {
  const { isAuthenticated, loading } = useAuth()
  if (!loading && isAuthenticated) return <Navigate to="/dashboard" replace />
  return (
    <div className="landing">
      <nav className="landing-nav" aria-label="Primary navigation">
        <Link className="landing-brand" to="/">
          <span>
            <ScanSearch size={21} />
          </span>
          Planly
        </Link>
        <div>
          <a href="#workflow">Features</a>
          {!hosted && <Link to="/login">Sign in</Link>}
          <Link className="landing-button" to={hosted ? '/plan-studio-demo' : '/register'}>
            {hosted ? 'Open Studio' : 'Get started'}
            <ArrowRight size={15} />
          </Link>
        </div>
      </nav>
      <main>
        <div className="landing-hero">
          <div>
            <div className="landing-overline">Plan Studio</div>
            <h1>
              A floor plan <br />
              in <em>your words.</em>
            </h1>
            <p>
              Describe your plot and rooms. Explore the result in 3D, refine it one wall at a time and take an
              editable DXF into CAD.
            </p>
            <div className="studio-links">
              {!hosted && (
                <Link className="landing-button" to="/plan-studio" state={{ studio: true }}>
                  Open AI Plan Studio <ArrowRight size={18} />
                </Link>
              )}
              <Link className={hosted ? 'landing-button' : undefined} to="/plan-studio-demo">
                Try the demo <ArrowRight size={18} />
              </Link>
            </div>
            <small>{!hosted && 'Sign in for AI and saved plans. '}The demo works without an account.</small>
          </div>
          <SampleHouse />
        </div>
        <section id="workflow" aria-label="Plan Studio features">
          {features.map(([Icon, title, text]) => (
            <article key={title}>
              <Icon size={24} />
              <h2>{title}</h2>
              <p>{text}</p>
            </article>
          ))}
        </section>
        <section className="review-intro">
          <div>
            <div className="landing-overline">
              Drawing review {hosted && ' · Requires a connected server'}
            </div>
            <h2>Already working with PDFs?</h2>
            <p>
              Index a project’s drawing set, follow references between sheets and review AI findings alongside
              the source page. Save each decision with a reason and reviewer.
            </p>
            {!hosted && (
              <Link to="/register">
                Create a workspace <ArrowRight size={16} />
              </Link>
            )}
          </div>
          <div className="sheet-pair">
            <div>
              <span>Source sheet</span>
              <strong>A-201 · North elevation</strong>
              <small>Page 12 · Callout 4/A-501</small>
            </div>
            <div>
              <span>Referenced detail</span>
              <strong>A-501 · Wall details</strong>
              <small>Detail 4 · Awaiting review</small>
            </div>
          </div>
        </section>
      </main>
      <footer>
        © {new Date().getFullYear()} Planly{' '}
        <span>Concept drawings require professional review before construction.</span>
      </footer>
    </div>
  )
}
