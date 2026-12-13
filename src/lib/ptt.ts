import { getMic } from './audio'
import { BRIDGE_HTTP_URL } from '../config'

/**
 * Push-to-talk: hold the space bar, speak, let go.
 *
 * The always-on loop has to guess when a sentence is over — it waits out a
 * stretch of silence, then the transcriber, then a settle window for a breath
 * mid-thought — and every one of those is time spent after the user has
 * already finished. Holding a key removes the guess: letting go IS the end of
 * the sentence, so the recording goes off the instant the key comes up.
 *
 * Records from the one shared microphone stream (a second getUserMedia makes
 * Chrome drop the first), and leaves the stream running when it is done.
 */

export type Hold = {
  /** Stop and hand back what was said, or '' for nothing usable. */
  finish: () => Promise<string>
  /** Throw the recording away. */
  cancel: () => void
}

/** Shorter than this is a tap, not speech. */
const MIN_MS = 350

function pickType(): string | undefined {
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) return t
  }
  return undefined
}

export async function startHold(): Promise<Hold> {
  const stream = await getMic()
  const type = pickType()
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  const began = performance.now()
  rec.start()

  const stopped = () =>
    new Promise<void>((resolve) => {
      if (rec.state === 'inactive') return resolve()
      rec.onstop = () => resolve()
      rec.stop()
    })

  return {
    async finish() {
      const held = performance.now() - began
      await stopped()
      if (held < MIN_MS || !chunks.length) return ''
      const blob = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' })
      const res = await fetch(`${BRIDGE_HTTP_URL}/stt`, {
        method: 'POST',
        headers: { 'content-type': blob.type },
        body: blob,
      })
      if (!res.ok) throw new Error(`Spracherkennung fehlgeschlagen (${res.status})`)
      const { text } = (await res.json()) as { text?: string }
      return (text ?? '').trim()
    },
    cancel() {
      void stopped()
      chunks.length = 0
    },
  }
}
