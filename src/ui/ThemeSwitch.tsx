import { motion } from 'framer-motion'
import { useStore } from '../store'
import type { Theme } from '../config'

/**
 * Light or dark, one click. A two-segment pill in the top bar; the knob
 * slides to the side that is on. Loses focus straight after the click so the
 * space bar (push-to-talk) never presses it a second time.
 */
export function ThemeSwitch() {
  const theme = useStore((s) => s.theme)
  const setTheme = useStore((s) => s.setTheme)

  const pick = (t: Theme) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur()
    setTheme(t)
  }

  return (
    <div className="theme-switch" role="group" aria-label="Design">
      {(['light', 'dark'] as const).map((t) => (
        <button
          key={t}
          type="button"
          className={theme === t ? 'on' : ''}
          aria-pressed={theme === t}
          title={t === 'light' ? 'Hell' : 'Dunkel'}
          onClick={pick(t)}
          onKeyDown={(e) => e.key === ' ' && e.preventDefault()}
        >
          {theme === t && (
            <motion.span
              layoutId="theme-knob"
              className="theme-knob"
              transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            />
          )}
          {t === 'light' ? (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="4.2" />
              {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
                <line key={a} x1="12" y1="2.6" x2="12" y2="5" transform={`rotate(${a} 12 12)`} />
              ))}
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1Z" />
            </svg>
          )}
          <span className="theme-label">{t === 'light' ? 'Hell' : 'Dunkel'}</span>
        </button>
      ))}
    </div>
  )
}
