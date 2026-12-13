import { homedir } from 'node:os'
import { join } from 'node:path'
import { readFileSync, statSync } from 'node:fs'
import { readRegisterText, writeRegisterText, insertNote, replaceSection } from './memory.mjs'

/**
 * The hourly status check, while GEHIRN is open.
 *
 * Deliberately no model call: everything here is read straight from its
 * source and written into the project register, so it costs nothing to run
 * every hour. What it reads:
 *
 *   - YouTube: subscriber and video counts from each channel's public page.
 *   - GTA clipping: the logs the TikTok and YouTube automations keep in
 *     ~/GTA-Clips/gta6 — how many clips are posted and queued, and the last
 *     line of the daily run log, which is where a failed run shows.
 *
 * KDP is not part of it on purpose: the only way to see the bookshelf is a
 * browser run, which costs real money per pass. The daily 19:45 automation
 * covers it.
 *
 * The result replaces one section of the register, "Live-Stand", each hour.
 * Changes in the YouTube numbers are also written as a dated line into the
 * channel's own section, so the register keeps a history without growing by
 * a line every hour when nothing happened.
 *
 * "While GEHIRN is open" means: at least one face is connected to the bridge.
 * Nobody looking, nothing runs.
 */

const HOUR = 60 * 60 * 1000
/** How often to look whether an hour has passed. */
const TICK = 5 * 60 * 1000

const CHANNELS = (process.env.JARVIS_YT_CHANNELS ?? 'SixthStreetClipz:Sixth Street,CatTVWindow:Cat TV')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s) => {
    const [handle, section] = s.split(':')
    return { handle: handle.replace(/^@/, ''), section: section ?? handle }
  })

const GTA_DIR = process.env.JARVIS_GTA_DIR ?? join(homedir(), 'GTA-Clips', 'gta6')

/** "1,2K" / "3.4 Mio." / "38" → a number, or null. */
function parseCount(raw) {
  if (!raw) return null
  const m = /([\d.,]+)\s*(K|Tsd\.?|M|Mio\.?)?/i.exec(raw)
  if (!m) return null
  const unit = (m[2] ?? '').toLowerCase()
  let n = m[1]
  if (unit) n = n.replace(',', '.')
  else n = n.replace(/[.,]/g, '')
  const v = Number.parseFloat(n)
  if (!Number.isFinite(v)) return null
  if (unit.startsWith('k') || unit.startsWith('tsd')) return Math.round(v * 1000)
  if (unit.startsWith('m')) return Math.round(v * 1_000_000)
  return Math.round(v)
}

/**
 * Subscribers and videos from a channel's public page. Asked for in English
 * with consent pre-set, so the page is the channel and not a cookie wall, and
 * the labels are predictable. Anything that does not parse comes back null —
 * the register says "nicht lesbar" rather than a wrong number.
 */
export async function youtubeCounts(handle) {
  const res = await fetch(`https://www.youtube.com/@${handle}/videos?hl=en&gl=US`, {
    headers: {
      'accept-language': 'en-US,en;q=0.9',
      'user-agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36',
      cookie: 'SOCS=CAI; CONSENT=YES+1',
    },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const html = await res.text()
  return parseYoutube(html)
}

/**
 * Only the page's accessibility labels are read — "3 subscribers, 37
 * videos" on the channel header. Matching the words anywhere in the page
 * picked up YouTube's own interface strings instead ("VIDEO_COUNT":
 * {"case1":"1 video"…}) and reported every channel as having one video.
 * A channel with no subscribers shows no subscriber label at all; that is
 * reported as null ("nicht angezeigt"), not guessed as zero.
 */
export function parseYoutube(html) {
  const labels = [...html.matchAll(/"accessibilityLabel":"([^"]{1,120})"/g)].map((m) => m[1])
  const find = (re) => {
    for (const l of labels) {
      const m = re.exec(l)
      if (m) return parseCount(m[1])
    }
    return null
  }
  return {
    subscribers: find(/(\d[\d.,]*\s*[KM]?)\s+subscribers?\b/i),
    videos: find(/(\d[\d.,]*\s*[KM]?)\s+videos?\b/i),
  }
}

function fileInfo(path) {
  try {
    const st = statSync(path)
    return { text: readFileSync(path, 'utf8'), mtime: st.mtime }
  } catch {
    return null
  }
}

const when = (d) =>
  new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)

/** Rows of a TSV log, header and blank lines left out. */
function rows(text) {
  const lines = text.split('\n').filter((l) => l.trim())
  return lines.length && /\t/.test(lines[0]) && !/^\d/.test(lines[0]) ? lines.slice(1) : lines
}

function gtaLines() {
  const out = []
  const tiktok = fileInfo(join(GTA_DIR, 'upload', 'tiktok-log.tsv'))
  out.push(
    tiktok
      ? `- TikTok-Log: ${rows(tiktok.text).length} Einträge, zuletzt geändert ${when(tiktok.mtime)}`
      : '- TikTok-Log: nicht gefunden',
  )
  const queue = fileInfo(join(GTA_DIR, 'upload', 'warteschlange.tsv'))
  out.push(
    queue
      ? `- YouTube-Warteschlange: ${rows(queue.text).length} Zeilen, zuletzt geändert ${when(queue.mtime)}`
      : '- YouTube-Warteschlange: nicht gefunden',
  )
  const log = fileInfo(join(GTA_DIR, 'tageslauf-log.md'))
  if (log) {
    const last = log.text.split('\n').filter((l) => l.trim()).slice(-1)[0] ?? ''
    out.push(`- Tageslauf zuletzt ${when(log.mtime)}: ${last.replace(/^[-*#\s]+/, '').slice(0, 220)}`)
  } else {
    out.push('- Tageslauf-Log: nicht gefunden')
  }
  return out
}

/** Last numbers seen per channel, to tell a change from an hour of nothing. */
const previous = new Map()

export async function runStandCheck() {
  const now = new Date()
  const lines = [`- Geprüft: ${when(now)} (läuft stündlich, solange GEHIRN offen ist; KDP nicht enthalten)`]
  const changes = []

  for (const ch of CHANNELS) {
    try {
      const c = await youtubeCounts(ch.handle)
      const subs = c.subscribers ?? 'keine angezeigt'
      const vids = c.videos ?? 'nicht lesbar'
      lines.push(`- YouTube @${ch.handle}: ${subs} Abos, ${vids} Videos`)
      const before = previous.get(ch.handle)
      if (before && c.videos !== null) {
        const parts = []
        if (c.subscribers !== before.subscribers) parts.push(`Abos ${before.subscribers ?? 0} → ${c.subscribers ?? 0}`)
        if (c.videos !== before.videos) parts.push(`Videos ${before.videos} → ${c.videos}`)
        if (parts.length) changes.push({ section: ch.section, text: parts.join(', ') })
      }
      if (c.videos !== null) previous.set(ch.handle, c)
    } catch (err) {
      lines.push(`- YouTube @${ch.handle}: nicht erreichbar (${err.message})`)
    }
  }

  lines.push(...gtaLines())

  let text = readRegisterText() ?? '# Projekt-Register\n'
  text = replaceSection(text, 'Live-Stand (automatisch)', lines.join('\n'))
  for (const c of changes) {
    const day = new Intl.DateTimeFormat('de-DE', {
      timeZone: 'Europe/Berlin',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(now)
    text = insertNote(text, c.section, `- ${day}: ${c.text}`)
  }
  writeRegisterText(text)
  console.log(`[jarvis] status check written (${changes.length} change${changes.length === 1 ? '' : 's'})`)
}

/**
 * Start the timer. `isActive` says whether a face is connected. The first
 * check runs as soon as someone is there; after that, at most once an hour.
 */
export function startStandCheck(isActive) {
  if (process.env.JARVIS_STATUS_CHECK === '0') return
  let last = 0
  let running = false
  const tick = async () => {
    if (running || !isActive() || Date.now() - last < HOUR) return
    running = true
    last = Date.now()
    try {
      await runStandCheck()
    } catch (err) {
      console.warn('[jarvis] status check failed:', err?.message ?? err)
    } finally {
      running = false
    }
  }
  setInterval(tick, TICK).unref()
  return tick
}
