import { useEffect, useRef } from 'react'
import { AnimatePresence, motion, animate } from 'framer-motion'
import { useStore, type Slide, type SlideItem } from '../store'
import { onSentence } from '../lib/tts'

/**
 * The mini-presentation: a short explainer he talks through.
 *
 * Slides advance one per sentence he SPEAKS — the voice is the clock, so the
 * picture changes as he starts the sentence about it rather than when the text
 * streamed in. If he says fewer sentences than there are slides (or the voice
 * is off) the rest play on a timer once he falls quiet, so nothing he built is
 * left unseen.
 *
 * Everything here is plain text from the store; nothing is parsed as markup.
 */

const ACCENTS: Record<string, string> = {
  default: 'var(--interface)',
  amber: '#ffb547',
  violet: '#c77dff',
  green: '#4dffa6',
  red: '#ff5a6a',
}

/** After he stops talking, how long each remaining slide stays up. */
const TAIL_MS = 3800

export function Presentation() {
  const deck = useStore((s) => s.deck)
  const step = useStore((s) => s.deckStep)
  const phase = useStore((s) => s.phase)
  const spoken = useRef(0)

  // One slide per spoken sentence, counted from when this deck arrived.
  useEffect(() => {
    spoken.current = 0
    if (!deck) return
    return onSentence(() => {
      const n = spoken.current++
      if (n > 0) useStore.getState().setDeckStep(n)
    })
  }, [deck])

  // Quiet again with slides left over: play them out on a timer.
  const talking = phase === 'speaking' || phase === 'thinking' || phase === 'tooling'
  useEffect(() => {
    if (!deck || talking || step >= deck.slides.length - 1) return
    const t = setTimeout(() => useStore.getState().setDeckStep(step + 1), TAIL_MS)
    return () => clearTimeout(t)
  }, [deck, talking, step])

  // Escape closes it, arrow keys step through by hand.
  useEffect(() => {
    if (!deck) return
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState()
      if (e.key === 'Escape') s.closeDeck()
      else if (e.key === 'ArrowRight') s.setDeckStep(s.deckStep + 1)
      else if (e.key === 'ArrowLeft') s.setDeckStep(s.deckStep - 1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deck])

  const slide = deck?.slides[step]

  return (
    <AnimatePresence>
      {deck && slide && (
        <motion.div
          key={deck.id}
          className="deck"
          style={{ ['--accent' as string]: ACCENTS[deck.accent] ?? ACCENTS.default }}
          initial={{ opacity: 0, scale: 0.96, filter: 'blur(6px)' }}
          animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
          exit={{ opacity: 0, scale: 0.98, filter: 'blur(6px)' }}
          transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <header className="deck-head">
            <span className="deck-title">{deck.title}</span>
            <span className="deck-count">
              {String(step + 1).padStart(2, '0')} / {String(deck.slides.length).padStart(2, '0')}
            </span>
            <button className="deck-close" onClick={() => useStore.getState().closeDeck()} aria-label="Schließen">
              ×
            </button>
          </header>

          <div className="deck-stage">
            <AnimatePresence mode="wait">
              <motion.section
                key={step}
                className={`deck-slide deck-${slide.kind}`}
                initial={{ opacity: 0, x: 40 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -40 }}
                transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
              >
                <SlideBody slide={slide} />
              </motion.section>
            </AnimatePresence>
          </div>

          <footer className="deck-progress">
            {deck.slides.map((_, i) => (
              <button
                key={i}
                className={i === step ? 'on' : i < step ? 'past' : ''}
                onClick={() => useStore.getState().setDeckStep(i)}
                aria-label={`Folie ${i + 1}`}
              />
            ))}
          </footer>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

const rise = (i: number) => ({
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { delay: 0.15 + i * 0.12, duration: 0.4 },
})

function SlideBody({ slide }: { slide: Slide }) {
  const items = slide.items ?? []
  switch (slide.kind) {
    case 'title':
      return (
        <>
          <motion.h1 {...rise(0)}>{slide.heading}</motion.h1>
          {slide.sub && <motion.p className="deck-sub" {...rise(1)}>{slide.sub}</motion.p>}
          <motion.div
            className="deck-rule"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ delay: 0.4, duration: 0.7 }}
          />
        </>
      )

    case 'stat':
      return (
        <>
          <motion.h2 {...rise(0)}>{slide.heading}</motion.h2>
          {slide.big && <BigFigure text={slide.big} />}
          {slide.sub && <motion.p className="deck-sub" {...rise(2)}>{slide.sub}</motion.p>}
          {items.length > 0 && (
            <div className="deck-minis">
              {items.slice(0, 3).map((it, i) => (
                <motion.div key={i} className="deck-mini" {...rise(3 + i)}>
                  <b>{it.note ?? (it.value !== undefined ? fmt(it.value) : '')}</b>
                  <span>{it.label}</span>
                </motion.div>
              ))}
            </div>
          )}
        </>
      )

    case 'bars': {
      const max = Math.max(1, ...items.map((it) => it.value ?? 0))
      return (
        <>
          <motion.h2 {...rise(0)}>{slide.heading}</motion.h2>
          {slide.sub && <motion.p className="deck-sub" {...rise(1)}>{slide.sub}</motion.p>}
          <div className="deck-bars">
            {items.map((it, i) => (
              <motion.div key={i} className="deck-bar" {...rise(1 + i)}>
                <span className="deck-bar-label">{it.label}</span>
                <span className="deck-bar-track">
                  <motion.span
                    className="deck-bar-fill"
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: Math.max(0.015, (it.value ?? 0) / max) }}
                    transition={{ delay: 0.3 + i * 0.12, duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }}
                  />
                </span>
                <span className="deck-bar-value">{it.note ?? fmt(it.value ?? 0)}</span>
              </motion.div>
            ))}
          </div>
        </>
      )
    }

    case 'steps':
      return (
        <>
          <motion.h2 {...rise(0)}>{slide.heading}</motion.h2>
          {slide.sub && <motion.p className="deck-sub" {...rise(1)}>{slide.sub}</motion.p>}
          <ol className="deck-steps">
            {items.map((it, i) => (
              <motion.li key={i} className={`st-${it.state ?? 'next'}`} {...rise(1 + i)}>
                <span className="deck-step-dot">{stepGlyph(it, i)}</span>
                <span className="deck-step-text">
                  {it.label}
                  {it.note && <em>{it.note}</em>}
                </span>
              </motion.li>
            ))}
          </ol>
        </>
      )

    default:
      return (
        <>
          <motion.h2 {...rise(0)}>{slide.heading}</motion.h2>
          {slide.sub && <motion.p className="deck-sub" {...rise(1)}>{slide.sub}</motion.p>}
          <ul className="deck-points">
            {items.map((it, i) => (
              <motion.li key={i} {...rise(1 + i)}>
                {it.label}
                {it.note && <em>{it.note}</em>}
              </motion.li>
            ))}
          </ul>
        </>
      )
  }
}

function stepGlyph(it: SlideItem, i: number) {
  if (it.state === 'done') return '✓'
  if (it.state === 'blocked') return '!'
  return String(i + 1)
}

const fmt = (n: number) => n.toLocaleString('de-DE')

/**
 * The headline figure, counted up when it is a plain number ("5.530", "37"),
 * shown as written otherwise ("6,99 €", "keine").
 */
function BigFigure({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const m = /^(\d{1,3}(?:\.\d{3})*|\d+)$/.exec(text.trim())
    if (!m) {
      el.textContent = text
      return
    }
    const target = Number(m[1].replace(/\./g, ''))
    const controls = animate(0, target, {
      duration: Math.min(1.6, 0.5 + target / 4000),
      ease: [0.2, 0.8, 0.2, 1],
      onUpdate: (v) => {
        el.textContent = Math.round(v).toLocaleString('de-DE')
      },
    })
    return () => controls.stop()
  }, [text])
  return (
    <motion.div
      ref={ref}
      className="deck-big"
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 0.2, duration: 0.5 }}
    >
      {text}
    </motion.div>
  )
}
