import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useStore, type StandCard } from '../store'

/**
 * The right-hand column of the light theme: one frosted card per project,
 * straight from the bridge's hourly status check — the same numbers GEHIRN
 * answers from, so what is on screen and what he says never disagree.
 *
 * Steps aside while a presentation is up: two stacks of cards on one side
 * of the screen is one too many.
 */

const time = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
  } catch {
    return ''
  }
}

const top = (cards: StandCard[]) => Math.max(1, ...cards.map((c) => c.value ?? 0))

const fmt = (n: number) => new Intl.NumberFormat('de-DE').format(n)

/**
 * A looping clip behind the card, if one was dropped in public/clips/ under
 * the card's id (yt-<handle>.mp4, gta.mp4, kdp.mp4). The clips are kept
 * local — a missing file just leaves the plain card.
 */
function Clip({ id }: { id: string }) {
  const [ok, setOk] = useState(true)
  if (!ok) return null
  return (
    <video
      className="stand-clip"
      src={`/clips/${id}.mp4`}
      autoPlay
      muted
      loop
      playsInline
      preload="auto"
      onError={() => setOk(false)}
    />
  )
}

function Card({ c, i, share }: { c: StandCard; i: number; share: number | null }) {
  return (
    <motion.div
      className={`stand-card stand-${c.state}`}
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ type: 'spring', stiffness: 260, damping: 28, delay: i * 0.06 }}
    >
      <Clip id={c.id} />
      <div className="stand-head">
        <span className="stand-dot" />
        <span className="stand-name">{c.name}</span>
        <span className="stand-note">{c.note}</span>
      </div>
      {c.value !== null && (
        <div className="stand-figure">
          <span className="stand-value">{fmt(c.value)}</span>
          <span className="stand-unit">{c.unit}</span>
        </div>
      )}
      {share !== null && (
        <div className="stand-bar">
          <i style={{ width: `${Math.max(4, share * 100)}%` }} />
        </div>
      )}
      {c.sub && <div className="stand-sub">{c.sub}</div>}
    </motion.div>
  )
}

export function StatusColumn() {
  const stand = useStore((s) => s.stand)
  const deck = useStore((s) => s.deck)
  const phase = useStore((s) => s.phase)
  const show = !deck && phase !== 'offline' && phase !== 'boot'

  return (
    <AnimatePresence>
      {show && (
        <motion.aside
          className="stand"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="stand-title">
            <span>Aktueller Stand</span>
            {stand && <span className="stand-time">{time(stand.checked)}</span>}
          </div>
          {stand ? (
            stand.cards.map((c, i) => (
              // The bar compares like with like: each number against the
              // largest one in the column, so the busiest project reads at a glance.
              <Card key={c.id} c={c} i={i} share={c.value === null ? null : c.value / top(stand.cards)} />
            ))
          ) : (
            <div className="stand-card stand-idle">
              <div className="stand-sub">Wird geprüft …</div>
            </div>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
