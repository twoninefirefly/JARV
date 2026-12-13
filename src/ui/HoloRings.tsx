import { useEffect, useRef, useState } from 'react'
import { useStore, type Phase } from '../store'
import { coreOnScreen } from '../scene/layout'

/**
 * The instrument rings around the holographic core: a fine tick scale,
 * segmented arcs turning against each other, a live voice arc and a few
 * small readouts. Drawn in SVG over the scene so every line stays a crisp
 * hairline at any resolution — the network behind it carries the glow.
 *
 * Nothing on it is invented: the readouts are the state, the voice level and
 * the clock.
 */

const PHASE_LABEL: Record<Phase, string> = {
  offline: 'AUS',
  boot: 'START',
  dormant: 'BEREIT',
  waking: 'AKTIV',
  listening: 'HÖRT ZU',
  thinking: 'DENKT',
  tooling: 'ARBEITET',
  speaking: 'SPRICHT',
}

/** Seconds per turn of the slow ring, by state — effort reads as speed. */
const PERIOD: Record<Phase, number> = {
  offline: 240,
  boot: 30,
  dormant: 160,
  waking: 40,
  listening: 70,
  thinking: 22,
  tooling: 16,
  speaking: 55,
}

function arc(r: number, from: number, to: number) {
  const a = ((from - 90) * Math.PI) / 180
  const b = ((to - 90) * Math.PI) / 180
  const large = to - from > 180 ? 1 : 0
  return `M ${r * Math.cos(a)} ${r * Math.sin(a)} A ${r} ${r} 0 ${large} 1 ${r * Math.cos(b)} ${r * Math.sin(b)}`
}

export function HoloRings() {
  const phase = useStore((s) => s.phase)
  const [box, setBox] = useState(() => coreOnScreen(window.innerWidth, window.innerHeight))
  const levelArc = useRef<SVGPathElement>(null)
  const levelText = useRef<SVGTextElement>(null)
  const clock = useRef<SVGTextElement>(null)

  useEffect(() => {
    const fit = () => setBox(coreOnScreen(window.innerWidth, window.innerHeight))
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  // Voice level and clock written straight into the DOM, once a frame — a
  // React render sixty times a second for two numbers is waste.
  useEffect(() => {
    let raf = 0
    let shown = 0
    const tick = () => {
      const lv = useStore.getState().level
      shown += (lv - shown) * 0.25
      const len = Math.max(0.5, Math.min(1, shown) * 100)
      levelArc.current?.setAttribute('stroke-dasharray', `${len} 100`)
      if (levelText.current) levelText.current.textContent = `PEGEL ${String(Math.round(shown * 100)).padStart(3, '0')}`
      if (clock.current) {
        clock.current.textContent = new Date().toLocaleTimeString('de-DE', { hour12: false })
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const r = box.r
  const on = phase !== 'offline' && phase !== 'boot'
  const ticks = Array.from({ length: 120 }, (_, i) => i)

  return (
    <svg
      className={`holo-rings ${on ? 'on' : ''}`}
      style={{
        left: box.x - r * 1.45,
        top: box.y - r * 1.45,
        width: r * 2.9,
        height: r * 2.9,
        ['--period' as string]: `${PERIOD[phase]}s`,
      }}
      viewBox={`${-r * 1.45} ${-r * 1.45} ${r * 2.9} ${r * 2.9}`}
      aria-hidden="true"
    >
      {/* Tick scale, turning slowly. */}
      <g className="hr-spin">
        <circle r={r * 1.3} className="hr-anchor" />
        <circle r={r * 1.2} className="hr-line hr-faint" />
        {ticks.map((i) => {
          const major = i % 10 === 0
          const a = (i * 3 * Math.PI) / 180
          const r0 = r * 1.2
          const r1 = r * (major ? 1.25 : 1.225)
          return (
            <line
              key={i}
              x1={r0 * Math.sin(a)}
              y1={-r0 * Math.cos(a)}
              x2={r1 * Math.sin(a)}
              y2={-r1 * Math.cos(a)}
              className={major ? 'hr-line' : 'hr-line hr-faint'}
            />
          )
        })}
      </g>

      {/* Segmented arcs, counter-rotating. */}
      <g className="hr-spin-rev">
        <circle r={r * 1.3} className="hr-anchor" />
        <path d={arc(r * 1.1, 10, 95)} className="hr-arc" />
        <path d={arc(r * 1.1, 130, 150)} className="hr-arc" />
        <path d={arc(r * 1.1, 200, 300)} className="hr-arc" />
        <path d={arc(r * 1.1, 318, 330)} className="hr-arc" />
      </g>
      <g className="hr-spin-fast">
        <circle r={r * 1.3} className="hr-anchor" />
        <path d={arc(r * 1.04, 40, 70)} className="hr-arc hr-thin" />
        <path d={arc(r * 1.04, 220, 280)} className="hr-arc hr-thin" />
        <circle r={r * 1.04} className="hr-line hr-dash" />
      </g>

      {/* Voice: an arc that fills with the level. pathLength normalises it. */}
      <path d={arc(r * 1.155, -60, 60)} className="hr-line hr-faint" />
      <path ref={levelArc} d={arc(r * 1.155, -60, 60)} pathLength={100} className="hr-level" />

      {/* Brackets at the diagonals. */}
      {[45, 135, 225, 315].map((deg) => (
        <path key={deg} d={arc(r * 1.32, deg - 6, deg + 6)} className="hr-line hr-bracket" />
      ))}

      {/* Readouts. */}
      <text x={0} y={-r * 1.36} className="hr-text hr-mid">
        GEHIRN · NEURALKERN
      </text>
      <text x={0} y={-r * 1.22} className="hr-text hr-mid hr-strong">
        {PHASE_LABEL[phase]}
      </text>
      <text ref={levelText} x={r * 1.0} y={r * 1.22} className="hr-text hr-start">
        PEGEL 000
      </text>
      <text ref={clock} x={-r * 1.0} y={r * 1.22} className="hr-text hr-end">
        00:00:00
      </text>
    </svg>
  )
}
