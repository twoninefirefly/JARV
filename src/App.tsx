import { useEffect, useRef } from 'react'
import { Scene } from './scene/Scene'
import { Hud } from './ui/Hud'
import { Boot, BOOT_EXIT_MS, BOOT_MS } from './ui/Boot'
import { Film } from './ui/Film'
import { armFilm, filmArmed, playFilm, skipFilm } from './lib/film'
import { Ignition } from './ui/Ignition'
import { Diagnostics } from './ui/Diagnostics'
import { useStore } from './store'
import { startVoice, type Voice, type VoiceMode } from './lib/voice'
import { createSpeaker, cycleVoice, currentVoiceName, onSentence } from './lib/tts'
import * as sfx from './lib/sfx'
import * as music from './lib/music'
import * as hands from './lib/hands'
import { listenForClap } from './lib/clap'
import * as camera from './lib/camera'
import * as kokoro from './lib/kokoro'
import { TTS_ENGINE, INTRO_LINE, FILM_LINE, FILM_ENABLED } from './config'
import { forTool, attention, working } from './lib/fillers'
import {
  ask,
  warm,
  interrupt,
  watchServers,
  watchPanels,
  watchBlades,
  watchDeck,
  watchStand,
  watchCapture,
  watchUi,
  watchConnection,
  connectedLabels,
  usingBridge,
  type Msg,
} from './lib/brain'
import { startAnalyser, micLevel } from './lib/audio'
import { startHold, type Hold } from './lib/ptt'
import { probeCapabilities } from './lib/capabilities'
import { env } from './config'

/**
 * The conversation.
 *
 * This used to be a sequential loop — greet, await a capture, await an answer,
 * repeat — with the microphone opened and closed around each step. That shape
 * cannot be interrupted: while it is awaiting the answer, nothing is listening,
 * so there is no way for the user to get a word in.
 *
 * It is an event machine now. The voice loop runs continuously and pushes
 * events at us; every one of them is legal in every phase. Saying anything at
 * all stops him talking, and whatever you say next becomes the new turn.
 */

/** How long to wait for someone to start speaking after he wakes. Generous:
 *  people say his name and *then* think about what they wanted. */
const AWAIT_SPEECH_MS = 14000

/** After an answer, how long the mic stays open for a follow-up before he
 *  drops back to standby. Long enough to add a thought without his name;
 *  short enough that a quiet room is not an open invitation. It was eleven
 *  seconds, and every one of them was a chance to hear the music, the room or
 *  himself as a question — each answer to which reopened the window. */
const FOLLOW_UP_MS = 7000

/** How long the start-up may keep the interface behind the intro film before
 *  going live anyway. Sized to fit well inside any clip worth shipping, so in
 *  practice the set-up finishes first and this never comes up. */
const GO_LIVE_MAX_MS = 4000

/** crypto.randomUUID needs a secure context, which a LAN address over plain
 *  http is not. Not worth failing a whole turn over an id. */
const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `id${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

/** The same names voice.ts accepts for the wake word — otherwise a turn that
 *  woke him as "travis" gets that word sent on to the model as a question.
 *  Gehirn is his name now; Jarvis and its mishearings stay, because habits
 *  outlive renames and a name that suddenly stops answering feels broken. */
const NAME = '(?:gehirn|jarvis|jarvys|jervis|travis|jarviss|java\'s|jarv)'
/** A bare vocative — "Jarvis", "hey jarvis" — with nothing asked. */
const BARE_NAME = new RegExp(`^(?:hey|hi|ok|okay|yo)?\\s*${NAME}[\\s,.!?]*$`, 'i')
/** A leading vocative on a real command: "Jarvis, what's the weather". */
const LEADING_NAME = new RegExp(`^(?:hey|hi|ok|okay|yo)?\\s*${NAME}\\b[\\s,.:!?-]*`, 'i')

export default function App() {
  const store = useStore
  const phase = useStore((s) => s.phase)
  const history = useRef<Msg[]>([])
  const speaker = useRef<ReturnType<typeof createSpeaker> | null>(null)
  const voice = useRef<Voice | null>(null)

  /**
   * Monotonic turn counter. Every await in a turn checks it on the way out:
   * if it has moved, that turn was superseded by a barge-in and must not touch
   * the phase, the speaker, or the busy state on its way to the floor.
   */
  const turn = useRef(0)
  const booting = useRef(false)
  /**
   * Set for as long as the intro is on screen — the sequence and the film —
   * and calling it jumps straight to the live interface. Null otherwise. The
   * space bar reads this before anything else, because once the interface has
   * gone live behind the film, space would otherwise mean "wake up" and a
   * press meant to skip a picture would start a conversation.
   */
  const skipIntro = useRef<(() => void) | null>(null)
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Push-to-talk: the recording while the space bar is held. */
  const holding = useRef<Hold | null>(null)
  /** Space is down but the recorder is still starting. */
  const holdPending = useRef(false)
  /** Space came up before the recorder had started. */
  const releasedEarly = useRef(false)
  /**
   * The turn in flight was asked with the space bar. While it is, the
   * always-on microphone stays out of it entirely: no barge-in by voice and
   * no open follow-up afterwards. Either of those let the tail of his own
   * voice, or the last words said as the key came up, through as a second
   * question — and he answered twice. Space is the way to interrupt him.
   */
  const pttTurn = useRef(false)
  const voicePoll = useRef<ReturnType<typeof setInterval> | null>(null)

  // -- helpers --------------------------------------------------------------

  const clearIdle = () => {
    if (idleTimer.current) clearTimeout(idleTimer.current)
    idleTimer.current = null
  }

  const silence = () => {
    speaker.current?.cancel()
    speaker.current = null
  }

  const goDormant = () => {
    clearIdle()
    silence()
    pttTurn.current = false
    turn.current++
    const s = store.getState()
    s.setCaption('')
    s.setActiveTool(null)
    music.working(false)
    music.duck(false)
    sfx.duck(false)
    s.setPhase('dormant')
  }

  /** Open the mic and wait. `window` is how long before he gives up. */
  const listen = (window: number) => {
    clearIdle()
    const s = store.getState()
    s.setCaption('')
    // Quiet bed while the mic is open — for the transcriber, not for taste.
    music.duck(true)
    s.setPhase('listening')
    sfx.play('listen')
    idleTimer.current = setTimeout(goDormant, window)
  }

  // -- one turn -------------------------------------------------------------

  /**
   * How long he may think in complete silence before saying something.
   *
   * Short enough that the pause never reads as a crash, long enough that a
   * quick answer isn't preceded by a pointless "wird erledigt". Most answers
   * that beat this never fire it.
   */
  const HOLDOVER_MS = 1100

  const respond = async (said: string): Promise<void> => {
    const mine = ++turn.current
    const stale = () => mine !== turn.current

    clearIdle()
    const s = store.getState()
    // Last turn's panels and blades go now, before the new answer starts
    // putting its own up. Anything the model marked sticky survives.
    s.clearPanels()
    s.clearBlades()
    s.closeDeck()
    s.setCaption('')
    s.pushTurn({ id: newId(), role: 'user', text: said })
    s.setPhase('thinking')

    const spk = createSpeaker()
    speaker.current = spk
    sfx.duck(true)
    music.duck(true)

    const turnId = newId()
    let started = false
    let filled = false

    /**
     * The transcript follows the voice, not the stream.
     *
     * The model writes far faster than anyone speaks, so appending each delta
     * as it arrived put whole paragraphs on screen while he was still on his
     * first sentence — reading ahead of him, which made the voice feel late.
     * Each sentence now appears as he starts saying it. What he never got to
     * say (no voice at all) is filled in once the answer is over.
     */
    let shown = ''
    const offSentence = onSentence((sentence) => {
      if (stale() || !started) return
      store.getState().appendToLastTurn((shown ? ' ' : '') + sentence)
      shown += (shown ? ' ' : '') + sentence
    })

    /**
     * Break the silence while he thinks.
     *
     * The filler below only fires when a tool runs. A question needing no tool
     * used to sit in total silence for however long the model took — and
     * silence is the one thing a voice interface cannot afford, because there
     * is no spinner to look at and the user cannot tell thinking from crashed.
     * It costs nothing either: the answer queues behind this line and starts
     * the moment it arrives.
     */
    const holdover = setTimeout(() => {
      if (stale() || started || filled) return
      filled = true
      spk.say(working())
    }, HOLDOVER_MS)

    try {
      const { text } = await ask(said, history.current, {
        onText: (delta) => {
          if (stale()) return
          if (!started) {
            started = true
            store.getState().setPhase('speaking')
            // The answer arriving is what ends the tool phase — a timer would
            // clear the readout while a slow tool was still running.
            store.getState().setActiveTool(null)
            music.working(false)
            store.getState().pushTurn({ id: turnId, role: 'jarvis', text: '' })
          }
          spk.push(delta)
        },
        onTool: (name) => {
          if (stale()) return
          // Only claim the tooling phase while he has nothing to say yet.
          // Setting it unconditionally pinned the machine in 'tooling' for the
          // rest of any answer that called a tool after it started talking,
          // which also broke the reactor's lip-sync for the remainder.
          if (!started) store.getState().setPhase('tooling')
          store.getState().setActiveTool(name)
          sfx.play('tool')
          music.working(true)
          // Say something the moment work starts — a tool can take ten seconds
          // and silence that long reads as a crash. Once per turn only; a
          // chain of five tools shouldn't produce five apologies.
          if (!filled && !started) {
            filled = true
            spk.say(forTool(name))
          }
        },
      })

      if (stale()) return

      // The bridge keeps conversation state in its own session, so history is
      // only threaded through on the direct path.
      if (!usingBridge) {
        history.current.push({ role: 'user', content: said })
        history.current.push({ role: 'assistant', content: text || '…' })
        if (history.current.length > 16) {
          history.current = history.current.slice(-16)
        }
      }

      await spk.end()
      if (stale()) return
      // Nothing was voiced — no speech engine worked — so show it all.
      if (!shown && text.trim()) store.getState().appendToLastTurn(text.trim())
      sfx.play('done')
    } catch (err) {
      if (stale()) return
      console.error(err)
      sfx.play('error')
      store
        .getState()
        .setError(err instanceof Error ? err.message : 'Etwas ist schiefgelaufen.')
    } finally {
      offSentence()
      clearTimeout(holdover)
      if (!stale()) {
        speaker.current = null
        sfx.duck(false)
        store.getState().setActiveTool(null)
        music.working(false)
        // Stay open. Having to say his name again to add one more sentence is
        // the difference between a conversation and a vending machine.
        //
        // The score stays DOWN while he listens and comes back up only when he
        // stands down (goDormant). Swelling it back the moment he stopped
        // talking put music into the microphone for the whole follow-up —
        // the worst possible moment to be feeding it noise.
        if (pttTurn.current) goDormant()
        else listen(FOLLOW_UP_MS)
      }
    }
  }

  // -- push-to-talk ---------------------------------------------------------

  /**
   * Space down: he stops whatever he is doing and listens until it comes up.
   * Nothing is guessed — letting go is the end of the sentence.
   */
  const beginHold = async () => {
    if (holding.current || holdPending.current) return
    holdPending.current = true
    releasedEarly.current = false
    clearIdle()
    skipFilm()
    const s = store.getState()
    s.setError(null)
    const phase = s.phase
    silence()
    if (phase === 'thinking' || phase === 'tooling' || phase === 'speaking') {
      turn.current++
      interrupt()
      s.setActiveTool(null)
      music.working(false)
      sfx.duck(false)
    }
    music.duck(true)
    s.setPhase('listening')
    s.setCaption('● Aufnahme – loslassen zum Senden')
    sfx.play('listen')
    try {
      holding.current = await startHold()
    } catch (err) {
      s.setCaption('')
      s.setError(err instanceof Error ? `Mikrofon: ${err.message}` : 'Mikrofon nicht verfügbar.')
      goDormant()
    } finally {
      holdPending.current = false
    }
    if (releasedEarly.current) void endHold()
  }

  /** Space up: send what was said, straight away. */
  const endHold = async () => {
    if (holdPending.current) {
      releasedEarly.current = true
      return
    }
    const h = holding.current
    if (!h) return
    holding.current = null
    const s = store.getState()
    s.setCaption('…')
    try {
      const said = await h.finish()
      s.setCaption('')
      if (said) {
        pttTurn.current = true
        void respond(said)
      }
      else {
        // Going quiet without a word read as "he heard me and ignored me".
        goDormant()
        s.setError('Nichts verstanden – Leertaste halten, sprechen, dann loslassen.')
        window.setTimeout(() => {
          if (store.getState().error?.startsWith('Nichts verstanden')) store.getState().setError(null)
        }, 4000)
      }
    } catch (err) {
      s.setCaption('')
      s.setError(err instanceof Error ? err.message : 'Spracherkennung fehlgeschlagen.')
      goDormant()
    }
  }

  // -- voice events ---------------------------------------------------------

  /** What the voice loop should do with what it hears, derived from phase. */
  const mode = (): VoiceMode => {
    // The space bar is down: the push-to-talk recorder is taking this speech,
    // and the always-on loop must not take it a second time.
    if (holding.current || holdPending.current) return 'deaf'
    const phase = store.getState().phase
    if (pttTurn.current && phase !== 'dormant') return 'deaf'
    switch (phase) {
      case 'offline':
      case 'boot':
        return 'deaf'
      case 'dormant':
        return 'wake'
      case 'waking':
      case 'listening':
        return 'command'
      default:
        return 'guard' // thinking, tooling, speaking
    }
  }

  const onWake = (trailing: string) => {
    const phase = store.getState().phase
    if (phase === 'offline' || phase === 'boot') return
    pttTurn.current = false

    // He can now be awake while the intro film is still running — the loop
    // starts behind it. An answer delivered from behind a picture is an answer
    // nobody can see, so his name cuts the picture short. No-op once it is
    // over, which is every start-up after the first.
    skipFilm()

    store.getState().setError(null)
    sfx.play('wake')

    // "Jarvis, what's happening in AI this week" in one breath. Waiting for a
    // greeting he didn't need is the most common way an assistant wastes time.
    if (trailing) {
      void respond(trailing)
      return
    }

    store.getState().setPhase('waking')

    // Answer to his name. Deliberately NOT awaited any more: the microphone is
    // already open and the echo filter knows his voice, so the user can talk
    // straight over the greeting instead of waiting it out.
    const greeting = createSpeaker()
    speaker.current = greeting
    greeting.say(attention())
    void greeting.end()

    listen(AWAIT_SPEECH_MS)
  }

  /**
   * Someone started talking. This is the whole point of the rewrite: he stops,
   * immediately, whatever he was doing.
   */
  const onSpeechStart = () => {
    clearIdle()
    const phase = store.getState().phase
    if (phase === 'offline' || phase === 'boot' || phase === 'dormant') return

    const wasBusy =
      phase === 'thinking' || phase === 'tooling' || phase === 'speaking'

    silence()
    if (wasBusy) {
      // Abandon the answer in flight. The turn counter moves in respond()'s
      // replacement; bumping it here covers the case where nothing replaces it.
      turn.current++
      interrupt()
      store.getState().setActiveTool(null)
      music.working(false)
      sfx.duck(false)
    }
    // Someone is talking to him: keep the score out of the microphone.
    music.duck(true)
    store.getState().setPhase('listening')
  }

  const onUtterance = (text: string) => {
    const phase = store.getState().phase
    if (phase === 'offline' || phase === 'boot' || phase === 'dormant') return

    // People keep using his name as a vocative once they're already talking to
    // him. Strip it rather than sending "jarvis" to the model as a question.
    if (BARE_NAME.test(text)) {
      listen(AWAIT_SPEECH_MS)
      return
    }
    const said = text.replace(LEADING_NAME, '').trim()
    if (!said) {
      listen(AWAIT_SPEECH_MS)
      return
    }

    void respond(said)
  }

  const onPartial = (text: string) => {
    store.getState().setCaption(text)
  }

  const onVoiceError = (message: string) => {
    store.getState().setError(message)
  }

  // -- power on -------------------------------------------------------------

  const powerOn = async () => {
    // The ignition button and the space bar can both land here, and the phase
    // only moves after the first await — so without this a double press boots
    // twice, arming two voice loops and two download polls.
    if (booting.current) return
    booting.current = true

    try {
      await ignite()
    } catch (err) {
      // The guard must not outlive a failed boot. Audio unlock can be refused,
      // the microphone prompt dismissed, the bridge unreachable at the wrong
      // moment — and with the flag still latched the ignition button was dead
      // for the rest of the page, recoverable only by reloading. Reset it and
      // put the button back so the user can simply press it again.
      booting.current = false
      skipIntro.current = null
      console.error('[jarvis] power-up failed:', err)
      store.getState().setPhase('offline')
      store
        .getState()
        .setError(
          err instanceof Error
            ? `Hochfahren fehlgeschlagen: ${err.message}`
            : 'Hochfahren fehlgeschlagen. Zum erneuten Versuch klicken.',
        )
    }
  }

  const ignite = async () => {
    const s = store.getState()

    // Must happen inside the click handler — browsers won't start an
    // AudioContext or speech synthesis without a user gesture.
    await sfx.unlockAudio()
    sfx.play('boot')
    // The score. Must be started from inside this click handler for the same
    // reason as the rest of the audio.
    music.enable()
    music.playBoot()
    music.startAmbient()

    s.setPhase('boot')

    // Space during the intro goes straight to the point. `skipped` is read at
    // each step below; `skipping` lets the waits end early instead of running
    // out their clocks.
    let skipped = false
    const skipping = new Promise<void>((resolve) => {
      skipIntro.current = () => {
        if (skipped) return
        skipped = true
        speaker.current?.cancel()
        skipFilm()
        resolve()
      }
    })

    watchServers((servers) => store.getState().setConnected(servers))
    watchPanels((panel) => store.getState().pushPanel(panel))
    watchBlades((blade) => store.getState().pushBlade(blade))
    watchDeck((deck) => store.getState().showDeck(deck))
    watchStand((stand) => store.getState().setStand(stand))

    /**
     * JARVIS asking to see something.
     *
     * Announced on screen for as long as it takes, with whatever he said he was
     * looking for. The camera's own light is on too, but a hardware light that
     * appears with no explanation is exactly the thing that makes people
     * distrust an assistant — so the interface says it before they have to ask.
     */
    watchCapture(async (req) => {
      const note =
        req.mode === 'watch'
          ? req.when === 'past'
            ? req.reason || 'reviewing the last few seconds'
            : `${req.reason || 'watching'} · ${req.seconds}s`
          : req.reason || 'taking a look'
      store.getState().setLooking(note)

      // The past is only available if something has been remembering it, and
      // that only happens while the camera is on screen. Answering plainly
      // beats opening the camera and recording the next few seconds instead,
      // which is a different question from the one that was asked.
      if (req.mode === 'watch' && req.when === 'past' && camera.bufferedSeconds() < 1) {
        store.getState().setLooking(null)
        return {
          error:
            'There is no recent footage — the camera has to be open on screen ' +
            'for me to remember what just happened. Ask me to open the camera, ' +
            'and I can watch from then on.',
        }
      }

      // Held for the whole capture. Without this the stream can be torn down by
      // whoever else was using it half way through a six-second watch.
      let held = false
      try {
        await camera.holdCamera()
        held = true
        if (req.mode === 'look') return camera.grabFrame()
        if (req.when === 'past') {
          const grid = camera.recentGrid(req.seconds, 9)
          return grid ?? { error: 'There is not enough recent footage to review.' }
        }
        return await camera.watchAhead(req.seconds, 9)
      } catch (err) {
        return {
          error:
            (err as DOMException)?.name === 'NotAllowedError'
              ? 'The camera is not permitted, so I cannot see anything.'
              : `The camera could not be read: ${(err as Error)?.message ?? err}`,
        }
      } finally {
        if (held) camera.releaseCamera()
        store.getState().setLooking(null)
      }
    })

    // The interface is JARVIS's to drive. These arrive out of band, pushed
    // mid-turn the way panels are, so a command can retint the reactor or put
    // something into orbit while he is still speaking the sentence about it.
    watchUi((op, args) => {
      const s = store.getState()
      const a = (args ?? {}) as Record<string, never>
      switch (op) {
        case 'patch':
          s.applyUi(args)
          break
        case 'orbit':
          if (a.action === 'add') s.addOrbit(args)
          else if (a.action === 'remove') s.removeOrbit(String(a.id))
          else s.clearOrbits()
          break
        case 'effect':
          s.fireEffect(a.kind)
          break
        case 'reset':
          s.resetUi()
          break
        case 'screen':
          s.clearScreen(a.what ?? 'all')
          break
        default:
          console.warn('[jarvis] unknown ui op:', op, args)
      }
    })
    // In bridge mode the conversation lives in the agent session, which is tied
    // to the socket — so a drop silently wipes his memory while the transcript
    // on screen still shows it. Better to say so than to let him quietly forget.
    watchConnection((state) => {
      if (state === 'lost') {
        store.getState().setError('Verbindung zur Bridge verloren — verbinde neu.')
      } else if (state === 'reconnected') {
        store
          .getState()
          .setError('Bridge wieder verbunden. Das vorherige Gespräch wurde nicht behalten.')
      }
    })
    const warming = warm().catch((err: Error) => s.setError(err.message))

    if (!usingBridge && !env.anthropicKey) {
      s.setError(
        'Kein Anthropic-Schlüssel — .env.example nach .env.local kopieren und VITE_ANTHROPIC_API_KEY setzen.',
      )
    }

    // Pull the neural voice down during the boot sequence so the first
    // "Hey Jarvis" isn't waiting on an 86MB download. Deliberately not awaited
    // — if it's slow, JARVIS comes up on the system voice and swaps over the
    // moment the model is ready.
    if (TTS_ENGINE === 'kokoro') {
      void kokoro.load()
      voicePoll.current = setInterval(() => {
        const p = kokoro.loadProgress()
        if (kokoro.isReady() || kokoro.isUnavailable()) {
          store.getState().setBootNote('')
          if (voicePoll.current) clearInterval(voicePoll.current)
          voicePoll.current = null
        } else if (p > 0 && p < 1) {
          store.getState().setBootNote(`voice ${Math.round(p * 100)}%`)
        }
      }, 200)
    }

    // Ask the bridge which speech engines exist. This has to happen before the
    // sequence rather than after it: the introduction below is the first thing
    // he ever says, and asking afterwards meant that one line came out in the
    // browser's fallback voice while every line after it was ElevenLabs.
    await probeCapabilities()

    // The introduction, over the sequence rather than instead of it — nothing
    // below awaits it, so a slow cloud voice costs nothing and a failed one
    // costs a line rather than the boot.
    // One speaker for both lines, not two. A speaker plays one thing at a time,
    // so queueing the second line on the same one makes overlap impossible by
    // construction — no timing to tune, and nothing to go wrong on the day the
    // cloud voice is slow. Which is also why end() is not called here: it means
    // "no more text is coming", and more text is coming.
    const narrator = createSpeaker()
    speaker.current = narrator
    music.duck(true)
    if (!skipped) narrator.say(INTRO_LINE)

    // Decide now whether this start-up includes the film, because the length
    // of the whole thing depends on the answer and the sequence is about to
    // begin. Asked once rather than continuously: a clip that finishes
    // buffering halfway through the sequence has missed its slot, and letting
    // it join late would mean the boot could not say how long it will last.
    armFilm()

    // Exactly as long as the start-up sequence, which owns the number and
    // exports it. Retiming the animation used to mean remembering to retime
    // this too, and forgetting left either dead air on a shortened sequence or
    // a truncated last beat on a lengthened one.
    await Promise.race([new Promise((r) => setTimeout(r, BOOT_MS)), skipping])

    // The second line, only when there is a film to say it over: it describes
    // what the film shows, and without the film it describes nothing.
    if (filmArmed() && !skipped) narrator.say(FILM_LINE)
    void narrator.end().finally(() => music.duck(false))

    // The rest of the start-up, started now and running UNDERNEATH the film
    // rather than after it. Ten seconds of picture is ten seconds in which the
    // microphone, the analyser and the voice loop can come up unseen.
    const work = (async () => {
      await warming
      store.getState().setConnected(connectedLabels())
      store.getState().setVoice(currentVoiceName())

      // The analyser is what makes the reactor pulse with your voice. It needs
      // a getUserMedia stream; speech recognition does not, and gets its own.
      // So a failure here costs the animation and nothing else — saying "voice
      // input is unavailable" was both alarming and untrue.
      try {
        await startAnalyser()
      } catch {
        console.warn(
          '[jarvis] no microphone stream — the reactor will not pulse with ' +
            'your voice. Speech recognition is unaffected.',
        )
      }

      // One voice loop, started once, running until the page closes.
      voice.current = await startVoice({
        mode,
        onWake,
        onSpeechStart,
        onPartial,
        onUtterance,
        onError: onVoiceError,
      })
    })()

    /**
     * Leave the boot behind and go live — and this is the hand-over fixed.
     *
     * It used to run after the film: the picture faded off to reveal the boot
     * screen it had been covering — the mark, again, which the viewer had just
     * watched land — and only then did the mark give way to the sphere. Two
     * transitions with a redundant frame between them.
     *
     * Now the film calls this once it has covered the screen, so the swap
     * happens behind an opaque picture and the dissolve at the end lands
     * straight on the live interface. Memoised because there are two callers
     * and only one of them ever fires: the film, or — when there is no film to
     * hide behind — the line below.
     */
    let live: Promise<void> | null = null
    const goLive = () =>
      (live ??= (async () => {
        // Capped, and the cap is the point. The film calls this the moment it
        // covers the screen and then times its ending off the clip alone, so
        // anything still running here has a fixed budget to finish inside the
        // picture. Overrun it and the interface simply comes up a moment
        // early — a voice loop that is still connecting is invisible; a boot
        // screen still standing when the film dissolves is not.
        // A skip ends the wait at once: whoever pressed space wants the
        // interface now, and a voice loop finishing a second later is invisible.
        await Promise.race([
          work,
          new Promise((r) => setTimeout(r, GO_LIVE_MAX_MS)),
          skipping,
        ])
        store.getState().setPhase('dormant')
        // Not done until the boot overlay has finished leaving. The film waits
        // on this before it starts dissolving, and dissolving onto a mark that
        // is itself still fading out would put the old seam back.
        await new Promise((r) => setTimeout(r, BOOT_EXIT_MS))
      })())

    // Then the film, if there is one. Resolves immediately when there is not,
    // and early when someone presses a key or clicks — ten seconds is worth
    // watching once and worth skipping on the fiftieth start-up.
    if (!skipped) await playFilm(goLive)
    skipIntro.current = null
    await goLive()
    await work
  }

  // -- clap to start --------------------------------------------------------

  /**
   * A clap brings him up, as an alternative to the button.
   *
   * Only while the ignition screen is showing, and torn down the moment he
   * boots — the microphone is about to belong to the voice loop, and two
   * analysers arguing over the same stream is how you get an assistant that
   * hears half of what you say.
   *
   * Deliberately silent about failure. If the microphone is refused, or has not
   * been granted yet, the button is still right there; announcing an error
   * about a feature nobody asked for would be worse than quietly doing without.
   */
  useEffect(() => {
    if (phase !== 'offline') return
    let live: { stop: () => void } | null = null
    let gone = false
    void listenForClap(() => {
      if (!gone) void powerOn()
    }).then((l) => {
      if (gone) l.stop()
      else live = l
    })
    return () => {
      gone = true
      live?.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])

  // -- level pump + keys ----------------------------------------------------

  useEffect(() => {
    let raf = 0

    const pump = () => {
      const st = store.getState()
      // While speaking, follow JARVIS's own output rather than the mic, so the
      // orb lip-syncs instead of reacting to room noise.
      const lvl =
        st.phase === 'speaking' && speaker.current
          ? speaker.current.level()
          : micLevel()
      st.setLevel(lvl)
      raf = requestAnimationFrame(pump)
    }
    pump()

    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return

      // V auditions the next British voice installed on this machine. Which
      // ones exist varies per Mac, so hearing them beats trusting a ranking.
      // Bare V only — ⌘V and ⌃V are paste, and swallowing those was rude.
      if (
        e.key === 'v' &&
        !e.repeat &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault()
        const name = cycleVoice()
        store.getState().setVoice(name)
        silence()
        const demo = createSpeaker()
        speaker.current = demo
        demo.say(`Stimme auf ${name.replace(/\(.*?\)/g, '').trim()} gesetzt. Zu Diensten, Sir.`)
        void demo.end()
        return
      }

      // G puts the camera on and starts tracking hands. Off by default and
      // never implicit: a webcam that turns itself on because an interface
      // thought it might be useful is not a trade anyone agreed to.
      if (e.key === 'g' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        const on = store.getState().gestures
        if (on) {
          hands.disableHands()
          store.getState().setGestures(false)
        } else {
          store.getState().setError(null)
          void hands
            .enableHands()
            .then(() => store.getState().setGestures(true))
            .catch((err: Error) => {
              store.getState().setGestures(false)
              store
                .getState()
                .setError(
                  err?.name === 'NotAllowedError'
                    ? 'Kamerazugriff verweigert — Gestensteuerung nicht verfügbar.'
                    : `Gestensteuerung ließ sich nicht starten: ${err?.message ?? err}`,
                )
            })
        }
        return
      }

      // M switches the music off and on, and remembers it.
      if (e.key === 'm' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        music.toggleMute()
        return
      }

      // T speaks a fixed line, bypassing the wake word, the recogniser and the
      // model entirely. When "I can't hear him" is the report, this is the one
      // keypress that separates a broken voice engine from a broken voice loop
      // — and it prints the verdict rather than making you infer it.
      if (e.key === 't' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        silence()
        const t = createSpeaker()
        speaker.current = t
        t.say('Tonprobe. Wenn Sie das hören, funktioniert die Sprachausgabe, Sir.')
        void t.end().then(() => {
          const d = (window as unknown as Record<string, Record<string, unknown>>).__tts
          console.info('[jarvis] audio test →', d)
          if (d && d.started === 0 && d.rescued === 0) {
            store.getState().setError(
              `Kein Ton erzeugt. Maschine=${d.engine} Stimme=${d.voice} Fehler=${d.lastError || 'keiner'}`,
            )
          }
        })
        return
      }

      // Escape stands the whole thing down — the one thing the old build had
      // no key for at all.
      if (e.key === 'Escape') {
        e.preventDefault()
        if (store.getState().phase !== 'offline') goDormant()
        return
      }

      // Space starts a turn without the wake word. Worth using while filming so
      // a missed wake word doesn't cost a take.
      if (e.code !== 'Space' || e.repeat) return
      e.preventDefault()

      // During the intro, space means one thing: skip it.
      if (skipIntro.current) {
        skipIntro.current()
        return
      }

      const phase = store.getState().phase
      if (phase === 'offline') {
        void powerOn()
      } else if (phase === 'boot') {
        /* between the intro ending and going live — a moment, nothing to do */
      } else {
        // Held, not tapped: speak while it is down, let go to send.
        void beginHold()
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      if (holding.current || holdPending.current) {
        e.preventDefault()
        void endHold()
      }
    }
    // Focus leaving the window mid-hold would swallow the key-up: treat it as
    // letting go, rather than recording until the next press.
    const onBlur = () => {
      if (holding.current || holdPending.current) void endHold()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      holding.current?.cancel()
      clearIdle()
      if (voicePoll.current) clearInterval(voicePoll.current)
      voice.current?.stop()
      speaker.current?.cancel()
      // The camera must not outlive the page that turned it on.
      hands.disableHands()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <Scene />
      <Hud />
      <Boot />
      {/* Only mounted when the film is switched on: the element preloads,
          and a 4K clip nobody will see is a lot to buffer for nothing. */}
      {FILM_ENABLED && <Film />}
      <Diagnostics />
      <Ignition onStart={() => void powerOn()} />
    </>
  )
}
