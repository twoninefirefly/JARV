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
 *   - KDP: the short status file the "KDP Tagesbuch" routine writes to
 *     ~/Claude/kdp-stand.md after each run. The bookshelf itself is never
 *     opened from here: that takes a browser run, which costs real money per
 *     pass, so this only relays what the routine last saw.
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

/**
 * The posting log the GTA routines keep: one row per post, with a header row
 * naming the columns (ID, SLOT, KANAL, STATUS, POSTID, LINK, EINGEREICHT).
 * Read by header name so a column added later does not shift everything. Post
 * IDs and links stay out of the register — they are noise to say aloud.
 */
export function postLogLines(text) {
  const lines = text.split('\n').filter((l) => l.trim())
  if (!lines.length) return ['- Post-Log: leer']
  const head = lines[0].split('\t').map((h) => h.trim().toUpperCase())
  const col = (name) => head.indexOf(name)
  const [iSlot, iKanal, iStatus, iEin] = ['SLOT', 'KANAL', 'STATUS', 'EINGEREICHT'].map(col)
  if (iSlot < 0 || iKanal < 0) return [`- Post-Log: ${lines.length} Zeilen (Spalten nicht erkannt)`]
  const data = lines.slice(1).map((l) => l.split('\t'))
  const pick = (r, i) => (i >= 0 ? String(r[i] ?? '').trim() : '')
  const out = [`- Post-Log: ${data.length} Posts eingetragen`]
  for (const r of data.slice(-4)) {
    const ein = pick(r, iEin)
    out.push(
      `  - ${pick(r, iSlot)} ${pick(r, iKanal)}: ${pick(r, iStatus) || '?'}` +
        (ein && ein !== '-' ? `, eingereicht: ${ein.slice(0, 60)}` : ''),
    )
  }
  return out
}

function gtaLines() {
  const out = []
  const posts = fileInfo(join(GTA_DIR, 'upload', 'post-log.tsv'))
  if (posts) out.push(...postLogLines(posts.text))
  else {
    // The older single-channel log, from before both channels posted twice a day.
    const tiktok = fileInfo(join(GTA_DIR, 'upload', 'tiktok-log.tsv'))
    out.push(
      tiktok
        ? `- TikTok-Log: ${rows(tiktok.text).length} Einträge, zuletzt geändert ${when(tiktok.mtime)}`
        : '- Post-Log: nicht gefunden',
    )
  }
  const queue = fileInfo(join(GTA_DIR, 'upload', 'warteschlange.tsv'))
  out.push(
    queue
      ? `- Clip-Warteschlange: ${rows(queue.text).length} Zeilen, zuletzt geändert ${when(queue.mtime)}`
      : '- Clip-Warteschlange: nicht gefunden',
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

/**
 * The KDP status file. The KDP routine works in the cloud and keeps its real
 * records in the claude.ai project, which this machine cannot read — so at the
 * end of each run it writes a short plain summary here instead. Copied in as
 * it stands, clipped, never interpreted.
 */
const KDP_FILE = process.env.JARVIS_KDP_FILE ?? join(homedir(), 'Claude', 'kdp-stand.md')

export function kdpLines(file = fileInfo(KDP_FILE)) {
  if (!file) return null
  const body = file.text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 15)
    .map((l) => `  - ${l.replace(/^[-*#\s]+/, '').slice(0, 160)}`)
  return [`- KDP (Datei der Automation, geändert ${when(file.mtime)}):`, ...body]
}

/**
 * The same check, as data for the face's status column: one card per
 * project with a headline number, a sub-line and a state. Sent to every
 * connected face when a check finishes, and to a face as soon as it connects.
 * Nothing in it that the register does not already say — no IDs, no links.
 */
let latest = null
const listeners = new Set()

export function onStand(fn) {
  listeners.add(fn)
  if (latest) fn(latest)
  return () => listeners.delete(fn)
}

function publish(snapshot) {
  latest = snapshot
  for (const fn of listeners) {
    try {
      fn(snapshot)
    } catch {
      /* one broken face must not stop the others */
    }
  }
}

/** Posts in the GTA log, and the state of the most recent one. */
export function gtaCard() {
  const posts = fileInfo(join(GTA_DIR, 'upload', 'post-log.tsv'))
  const queue = fileInfo(join(GTA_DIR, 'upload', 'warteschlange.tsv'))
  const log = fileInfo(join(GTA_DIR, 'tageslauf-log.md'))
  let count = null
  let lastState = ''
  if (posts) {
    const lines = posts.text.split('\n').filter((l) => l.trim())
    const head = (lines[0] ?? '').split('\t').map((h) => h.trim().toUpperCase())
    const iStatus = head.indexOf('STATUS')
    const data = lines.slice(1)
    count = data.length
    const last = data[data.length - 1]?.split('\t')
    if (last && iStatus >= 0) lastState = String(last[iStatus] ?? '').trim()
  }
  const failed = /fehl|error|abgebrochen/i.test(lastState)
  return {
    id: 'gta',
    name: 'GTA-Clips',
    value: count,
    unit: 'Posts',
    sub: [
      queue ? `${rows(queue.text).length} in der Warteschlange` : null,
      lastState ? `zuletzt: ${lastState.slice(0, 40)}` : null,
    ]
      .filter(Boolean)
      .join(' · '),
    note: log ? `Tageslauf ${when(log.mtime)}` : 'kein Tageslauf-Log',
    state: !posts ? 'idle' : failed ? 'warn' : 'ok',
  }
}

export function kdpCard(file = fileInfo(KDP_FILE)) {
  if (!file) {
    return { id: 'kdp', name: 'KDP', value: null, unit: '', sub: 'noch keine Stand-Datei', note: 'kommt mit dem Tagesbuch um 20:10', state: 'idle' }
  }
  const first = file.text
    .split('\n')
    .map((l) => l.trim().replace(/^[-*#\s]+/, ''))
    .filter(Boolean)
  return {
    id: 'kdp',
    name: 'KDP',
    value: null,
    unit: '',
    sub: (first[0] ?? '').slice(0, 90),
    note: `Stand ${when(file.mtime)}`,
    state: /fehl|problem|blockiert|abgelehnt/i.test(file.text) ? 'warn' : 'ok',
  }
}

/** Last numbers seen per channel, to tell a change from an hour of nothing. */
const previous = new Map()

export async function runStandCheck() {
  const now = new Date()
  const lines = [`- Geprüft: ${when(now)} (läuft stündlich, solange GEHIRN offen ist)`]
  const changes = []
  const cards = []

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
      cards.push({
        id: `yt-${ch.handle}`,
        name: ch.section,
        value: c.videos,
        unit: 'Videos',
        sub: c.subscribers === null ? 'Abos nicht angezeigt' : `${c.subscribers} Abos`,
        note: 'YouTube',
        state: c.videos === null ? 'warn' : 'ok',
      })
    } catch (err) {
      lines.push(`- YouTube @${ch.handle}: nicht erreichbar (${err.message})`)
      cards.push({ id: `yt-${ch.handle}`, name: ch.section, value: null, unit: '', sub: 'nicht erreichbar', note: 'YouTube', state: 'warn' })
    }
  }

  lines.push(...gtaLines())
  cards.push(gtaCard(), kdpCard())
  publish({ checked: now.toISOString(), cards })
  lines.push(...(kdpLines() ?? ['- KDP: noch keine Stand-Datei (~/Claude/kdp-stand.md), die schreibt die Automation „KDP Tagesbuch“']))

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
