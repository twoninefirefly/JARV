import { useMemo } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import {
  EffectComposer,
  Bloom,
  ChromaticAberration,
  Vignette,
  Noise,
} from '@react-three/postprocessing'
import { BlendFunction } from 'postprocessing'
import * as THREE from 'three'
import { Core } from './Core'
import { Particles } from './Particles'
import { Orbits } from './Orbits'
import { Bust } from './Bust'
import { Veins } from './Veins'
import { Halo } from './Halo'
import { Terrain } from './Terrain'
import { useStore, phaseColor, accentFor, type Phase } from '../store'
import { STAGE } from '../config'
import { Neural } from './Neural'
import { HoloNet } from './HoloNet'
import { CAMERA_Z, CORE_FIT, FOV, LOOK_Y } from './layout'
import { HIST, HIST_STEP } from './voice'

/**
 * The core's colour as the figure's heart: warm in every state, brighter and
 * yellower the more engaged he is. The accent colours still dress the HUD; the
 * core is the one warm thing on a cold figure, as in the reference.
 */
const warmFor: Record<Phase, string> = {
  offline: '#5a2608',
  boot: '#ff7a14',
  dormant: '#e8661a',
  waking: '#ffb04a',
  listening: '#ffa640',
  thinking: '#ff9a2e',
  tooling: '#ffc46b',
  speaking: '#ffb85c',
}

/** Rings spin harder while JARVIS is working — reads as effort. */
const spinFor: Record<Phase, number> = {
  offline: 0.08, // barely turning — the machine is off
  boot: 3.2,
  dormant: 0.25,
  waking: 4.5,
  listening: 1.1,
  thinking: 2.8,
  tooling: 3.6,
  speaking: 1.4,
}

/**
 * Surface displacement amplitude. Both states where nothing is happening get
 * the calm figure: 'offline' is the quietest moment in the whole piece — the
 * reactor hasn't been powered on yet — so it must not be the most agitated
 * thing on screen.
 */
/*
 * Much lower than they were. At 0.13/0.26 on a unit sphere the displacement is
 * a quarter of the radius, which is not a reactor breathing — it is a potato.
 * The reference core is a clean circle whose surface only shimmers; the drama
 * belongs to the instrument rings around it, not to the silhouette.
 */
const AMP_CALM = 0.035
const AMP_LIVE = 0.085

/**
 * Everything the three children animate from, in one mutable object.
 *
 * These used to be render-time props, which had two consequences. The scene
 * subscribed to mic level, so the entire r3f tree reconciled sixty times a
 * second for numbers that never leave useFrame; and because they were only
 * delivered on a re-render, they were delivered late or — before the analyser
 * starts and `level` is a constant zero — not at all, which is why the ignition
 * screen never picked up its own spin rate.
 *
 * Nothing here belongs in React state. The scene is updated by mutation and
 * React only ever mounts it: Rig writes this object once per frame, the
 * children read it in their own useFrame. Children subscribe to the frame loop
 * before their parent does, so they are reading the previous frame's values —
 * one frame of lag on quantities that are all lerped anyway, and invisible.
 */
export type Drive = {
  color: THREE.Color
  /** 0..1 smoothed loudness, with an idle breath under it. */
  level: number
  /** Rotation multiplier for the drifting dust. */
  spin: number
  /** Target displacement amplitude for the core surface. */
  amp: number
  /** 0..1 power-up reveal — the ring assembles outwards from the centre. */
  open: number
  /**
   * 0..1, eased: how much the reactor is LISTENING — taking sound in. Drawn
   * as the ring leaning in and waves gathering toward the core.
   */
  listen: number
  /**
   * 0..1, eased: how much it is SPEAKING — sending sound out. Drawn as waves
   * leaving the core, one per syllable, and the core lighting with the voice.
   * The two are separate numbers rather than one signed one because the
   * crossfade between them has to pass through neither, not through zero.
   */
  speak: number
  /**
   * The raw voice level, without the idle breath folded into `level`. The
   * wave history is built from this: a breath is not a sound, and recording
   * it would send waves out of a reactor that is not saying anything.
   */
  voice: number
  /** Voice level history, newest first — see HIST. Mutated in place. */
  hist: number[]
  /**
   * 0..1: how far the figure has formed. Zero until the start-up is over,
   * then it streams out of the core over a few seconds.
   */
  form: number
  /**
   * The reactor slice of the ui state, already resolved and smoothed.
   *
   * Everything here is a no-op at UI_DEFAULTS: colour follows the phase exactly
   * as it always did, and the three multipliers sit at one.
   */
  reactor: {
    /** ui.reactor.color if set, otherwise the accent. */
    color: THREE.Color
    scale: number
    intensity: number
    /** Multiplier on the ring's own rotation rate. */
    spin: number
    /** 0 ring, 1 sphere, 2 wire — a number because it ends up in a uniform. */
    style: number
    visible: boolean
  }
}

/**
 * A colour target that only re-parses when the string actually changes.
 *
 * The colours in the ui slice are arbitrary CSS written by JARVIS, and
 * THREE.Color.set logs a warning for anything it cannot parse. Setting one
 * unconditionally per frame turns a single typo into sixty console lines a
 * second, which drowns everything else out during a demo.
 */
type Tint = { key: string; color: THREE.Color }

function aim(tint: Tint, css: string): THREE.Color {
  if (tint.key !== css) {
    tint.key = css
    tint.color.set(css)
  }
  return tint.color
}

const STYLE_INDEX = { ring: 0, sphere: 1, wire: 2 } as const

function Rig() {
  const theme = useStore((s) => s.theme)
  const drive = useMemo<Drive>(
    () => ({
      color: new THREE.Color(phaseColor.offline),
      level: 0,
      spin: spinFor.offline,
      amp: AMP_CALM,
      open: 0,
      listen: 0,
      speak: 0,
      voice: 0,
      hist: new Array<number>(HIST).fill(0),
      form: 0,
      reactor: {
        color: new THREE.Color(phaseColor.offline),
        scale: 1,
        intensity: 1,
        spin: 1,
        style: STYLE_INDEX.ring,
        visible: true,
      },
    }),
    [],
  )
  const target = useMemo<Tint>(() => ({ key: '', color: new THREE.Color() }), [])
  const reactorTarget = useMemo<Tint>(
    () => ({ key: '', color: new THREE.Color() }),
    [],
  )
  const histClock = useMemo(() => ({ t: 0 }), [])

  useFrame((state, dt) => {
    // Read imperatively rather than subscribing — see the note on Drive.
    const { phase, level, ui } = useStore.getState()

    // accentFor owns the accent -> palette -> phase resolution order. The scene
    // asking the store for the answer rather than working it out again is what
    // keeps the orb and the HUD from ever disagreeing about the colour.
    const accent = accentFor(phase, ui)
    drive.color.lerp(aim(target, accent), Math.min(1, dt * 2.5))

    const r = ui.reactor
    drive.reactor.color.lerp(
      aim(reactorTarget, r.color ?? (STAGE === 'bust' ? warmFor[phase] : accent)),
      Math.min(1, dt * 2.5),
    )
    // Smoothed rather than assigned, so "make it twice the size" grows into
    // place instead of snapping. The style is the exception: it is a mode, and
    // easing between two of them would drag the picture through the third.
    const k = Math.min(1, dt * 5)
    drive.reactor.scale += (r.scale - drive.reactor.scale) * k
    drive.reactor.intensity += (r.intensity - drive.reactor.intensity) * k
    drive.reactor.spin += (r.spin - drive.reactor.spin) * k
    drive.reactor.style = STYLE_INDEX[r.style] ?? STYLE_INDEX.ring
    drive.reactor.visible = r.visible

    drive.spin += (spinFor[phase] - drive.spin) * Math.min(1, dt * 2)
    drive.amp = phase === 'dormant' || phase === 'offline' ? AMP_CALM : AMP_LIVE
    // Held shut until the reactor is powered on, so the ring builds itself out
    // of the centre on the ignition click rather than simply appearing.
    drive.open = phase === 'offline' ? 0.28 : phase === 'boot' ? 0.7 : 1.6

    // Idle breathing so the orb is never completely still.
    const idle = phase === 'offline' ? 0.02 : phase === 'dormant' ? 0.05 : 0.12
    const breathe =
      (Math.sin(state.clock.elapsedTime * 0.9) * 0.5 + 0.5) * idle
    const want = Math.max(level, breathe)
    drive.level += (want - drive.level) * Math.min(1, dt * 9)
    drive.voice = level

    // Waking counts as listening: he has heard his name and is turning toward
    // you, which is the start of the same gesture.
    const listening = phase === 'listening' || phase === 'waking' ? 1 : 0
    const speaking = phase === 'speaking' ? 1 : 0
    // In quickly, out slowly — attention arrives at once and lingers a moment.
    drive.listen += (listening - drive.listen) * Math.min(1, dt * (listening ? 5 : 2.5))
    drive.speak += (speaking - drive.speak) * Math.min(1, dt * (speaking ? 5 : 2.5))

    // History on a fixed clock, not per frame, so waves travel at the same
    // speed on a 60Hz laptop and a 120Hz display. A long frame (a background
    // tab coming back) would otherwise replay a burst of identical samples; two
    // seconds of catch-up is the whole buffer.
    histClock.t = Math.min(histClock.t + dt, HIST * HIST_STEP)
    while (histClock.t >= HIST_STEP) {
      histClock.t -= HIST_STEP
      drive.hist.pop()
      drive.hist.unshift(level)
    }

    // The figure forms once the start-up is over, and not before: during the
    // sequence's reveal only the core is there, so the intro lands on the core
    // and the figure then streams out of it.
    if (phase === 'offline' || phase === 'boot') drive.form = 0
    else drive.form = Math.min(1, drive.form + dt / 3.2)

    // Slow drift on the camera keeps handheld-ish life in the shot. Smaller
    // with the figure: the start-up lands its last frame on the core's screen
    // position, and a wide drift would move the core out from under it.
    const t = state.clock.elapsedTime
    const sway = STAGE === 'bust' ? 0.3 : 1
    state.camera.position.x = Math.sin(t * 0.13) * 0.35 * sway
    state.camera.position.y = Math.cos(t * 0.17) * 0.22 * sway
    state.camera.lookAt(0, LOOK_Y, 0)
  })

  // Nothing in here is lit: both the core and the dust are raw ShaderMaterials,
  // which do not read the light list. The scene therefore has no lights at all.
  //
  // The tilted gyro rings that used to sit here are gone. Steeply tilted arcs
  // crossing in front of a complete circle do not read as depth — they read as
  // scratches on the lens, and as broken circles in a design whose whole
  // subject is one unbroken one.
  if (theme === 'light') return <Neural drive={drive} />
  if (STAGE === 'sphere') {
    return (
      <>
        <HoloNet drive={drive} fit={CORE_FIT} />
        <Particles drive={drive} />
        <Orbits />
      </>
    )
  }
  // Back to front. Everything is additive with no depth writes, so order only
  // matters for readability here, not for the picture.
  return (
    <>
      <Terrain drive={drive} />
      <Halo drive={drive} />
      <Particles drive={drive} dim={0.18} />
      <Bust drive={drive} />
      <Veins drive={drive} />
      <Core drive={drive} fit={CORE_FIT} gain={1.9} />
      <Orbits />
    </>
  )
}

export function Scene() {
  // Paused while the start-up sequence covers it completely. It still renders
  // during the ignition screen, which is what compiles its shaders ahead of
  // time, so resuming never has to compile anything at the reveal.
  const hidden = useStore((s) => s.stageHidden)
  const theme = useStore((s) => s.theme)
  return (
    <Canvas
      className="scene"
      frameloop={hidden ? 'never' : 'always'}
      camera={{ position: [0, 0, CAMERA_Z], fov: FOV }}
      gl={{ antialias: true, alpha: true }}
      dpr={[1, 2]}
    >
      <Rig />
      {/*
        multisampling={0} on purpose. The default is 8, which allocates a
        half-float MSAA target — at dpr 2 that is a 3200x1800 buffer — and there
        is not one polygon edge in this scene for it to smooth: everything is
        additive blobs, point sprites and lines, all of which are already
        soft-edged by their own falloff and then blurred again by bloom.

        Tone mapping is also deliberate, if less obviously so. EffectComposer
        forces gl.toneMapping to NoToneMapping while it is mounted (there is no
        prop for it), so the additive output clips instead of rolling off. That
        hard clip to white is the neon look this piece wants — the sweep and the
        rim are meant to blow out. If you ever want the filmic roll-off back,
        add a <ToneMapping mode={ToneMappingMode.ACES_FILMIC} /> effect at the
        end of this chain rather than touching the renderer.
      */}
      {theme === 'dark' && (
      <EffectComposer multisampling={0}>
        {/* Bloom is what turns additive lines into "hologram". */}
        <Bloom
          intensity={1.15}
          // A higher threshold keeps the mid-tones intact so the orb doesn't
          // flatten into a solid white disc.
          luminanceThreshold={0.22}
          luminanceSmoothing={0.85}
          mipmapBlur
          radius={0.72}
        />
        <ChromaticAberration
          offset={new THREE.Vector2(0.0009, 0.0012)}
          radialModulation={false}
          modulationOffset={0}
        />
        <Noise opacity={0.035} blendFunction={BlendFunction.OVERLAY} />
        <Vignette eskil={false} offset={0.22} darkness={0.95} />
      </EffectComposer>
      )}
    </Canvas>
  )
}
