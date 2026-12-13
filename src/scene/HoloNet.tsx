import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Drive } from './Scene'
import { CAMERA_Z } from './layout'

/**
 * The dark theme's core: a holographic neural network.
 *
 * Light on black, so everything here is additive and the bloom pass does the
 * rest — neurons glow, synapses are threads of light, and signals are
 * electric sparks with tails racing along the links. Depth matters: the far
 * side of the network is dimmer and smaller, which is what makes it read as a
 * volume in space rather than a drawing.
 *
 * The instrument rings around it live in the HUD (ui/HoloRings.tsx).
 *
 *   idle      — a slow turn, a few sparks, neurons breathing
 *   listening — the sparks run inward and the shell tightens
 *   thinking  — many sparks, faster turn, the core brightens
 *   speaking  — a shock wave of light travels outward through the neurons
 *               with every syllable, carried by the voice level
 *
 * The phase colour tints the whole thing a little, over a cyan base, so the
 * HUD and the core never disagree.
 */

const NODES = 220
const LINKS_PER_NODE = 3
const SPARKS = 70
const TAIL = 6
const R = 1.0

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

type Net = {
  pts: THREE.Vector3[]
  pos: Float32Array
  rad: Float32Array
  phase: Float32Array
  hue: Float32Array
  edges: [number, number][]
  linePos: Float32Array
  lineHue: Float32Array
}

function buildNet(): Net {
  const rand = rng(41)
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < NODES; i++) {
    const shell = i < NODES * 0.5
    const u = rand() * 2 - 1
    const th = rand() * Math.PI * 2
    const s = Math.sqrt(1 - u * u)
    const dir = new THREE.Vector3(s * Math.cos(th), u, s * Math.sin(th))
    const r = shell ? R * (0.88 + rand() * 0.12) : R * Math.pow(rand(), 0.75) * 0.85
    pts.push(dir.multiplyScalar(r))
  }
  const pos = new Float32Array(NODES * 3)
  const rad = new Float32Array(NODES)
  const phase = new Float32Array(NODES)
  const hue = new Float32Array(NODES)
  pts.forEach((p, i) => {
    p.toArray(pos, i * 3)
    rad[i] = p.length() / R
    phase[i] = rand() * Math.PI * 2
    // Mostly cyan, some white-hot, a few touched by the phase colour.
    hue[i] = rand()
  })
  const seen = new Set<string>()
  const edges: [number, number][] = []
  for (let i = 0; i < NODES; i++) {
    const near = pts
      .map((p, j) => ({ j, d: p.distanceToSquared(pts[i]) }))
      .filter((x) => x.j !== i)
      .sort((a, b) => a.d - b.d)
      .slice(0, LINKS_PER_NODE)
    for (const { j } of near) {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`
      if (seen.has(key)) continue
      seen.add(key)
      edges.push([i, j])
    }
  }
  const linePos = new Float32Array(edges.length * 6)
  const lineHue = new Float32Array(edges.length * 2)
  edges.forEach(([a, b], k) => {
    pts[a].toArray(linePos, k * 6)
    pts[b].toArray(linePos, k * 6 + 3)
    lineHue[k * 2] = hue[a]
    lineHue[k * 2 + 1] = hue[b]
  })
  return { pts, pos, rad, phase, hue, edges, linePos, lineHue }
}

const common = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uTint;
  uniform float uNear;
  uniform float uFar;
  vec3 tone(float h) {
    // 0..0.65 base cyan, 0.65..0.85 white-hot, rest the phase tint.
    vec3 c = uBase;
    c = mix(c, vec3(0.85, 0.97, 1.0), step(0.65, h) * (1.0 - step(0.85, h)));
    c = mix(c, uTint, step(0.85, h));
    return mix(c, uTint, 0.15);
  }
  float depthFade(vec4 mv) {
    float d = clamp((-mv.z - uNear) / (uFar - uNear), 0.0, 1.0);
    return mix(1.0, 0.16, d);
  }
`

const lineVert = /* glsl */ `
  attribute float hue;
  varying vec3 vColor;
  varying float vFade;
  ${common}
  void main() {
    vColor = tone(hue);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFade = depthFade(mv);
    gl_Position = projectionMatrix * mv;
  }
`
const lineFrag = /* glsl */ `
  varying vec3 vColor;
  varying float vFade;
  uniform float uOpacity;
  void main() {
    vec3 c = vColor * uOpacity * vFade;
    gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
  }
`

const dotVert = /* glsl */ `
  attribute float hue;
  attribute float size;
  attribute float bright;
  varying vec3 vColor;
  varying float vBright;
  uniform float uScale;
  ${common}
  void main() {
    vColor = tone(hue);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float f = depthFade(mv);
    vBright = bright * f;
    gl_PointSize = size * uScale / -mv.z * mix(0.6, 1.0, f);
    gl_Position = projectionMatrix * mv;
  }
`
const dotFrag = /* glsl */ `
  varying vec3 vColor;
  varying float vBright;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float core = smoothstep(0.35, 0.0, r);
    float glow = pow(1.0 - r, 3.0) * 0.6;
    vec3 c = mix(vColor, vec3(1.0), core * 0.7) * (core + glow);
    c *= vBright;
    gl_FragColor = vec4(c, clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0));
  }
`

/** The heart of it: a soft glow at the centre that swells while he works. */
const heartVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy;
    gl_Position = projectionMatrix * mv;
  }
`
const heartFrag = /* glsl */ `
  varying vec2 vUv;
  uniform vec3 uTint;
  uniform vec3 uBase;
  uniform float uGlow;
  void main() {
    float r = length(vUv);
    float a = exp(-r * r * 12.0) * (0.18 + uGlow * 0.6) + exp(-r * r * 3.0) * 0.03;
    vec3 c = mix(mix(uBase, uTint, 0.35), vec3(1.0), exp(-r * r * 30.0) * 0.6) * a;
    gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
  }
`

const ease = (a: number, b: number, k: number) => a + (b - a) * k

function material(vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    // Additive in colour AND in alpha. Plain AdditiveBlending writes the
    // shader's alpha into the canvas, and on a transparent canvas that turns
    // every dark pixel the core covers into opaque black.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  })
}

export function HoloNet({ drive, fit }: { drive: Drive; fit: number }) {
  const net = useMemo(buildNet, [])
  const outer = useRef<THREE.Group>(null)
  const inner = useRef<THREE.Group>(null)
  const eased = useMemo(() => ({ busy: 0.2, glow: 0, wave: 0, spin: 0.08, shock: 0, lastVoice: 0 }), [])

  const shared = useMemo(
    () => ({
      uBase: { value: new THREE.Color('#2fd8ff') },
      uTint: { value: new THREE.Color('#2fd8ff') },
      uNear: { value: CAMERA_Z - R * 1.6 },
      uFar: { value: CAMERA_Z + R * 1.6 },
    }),
    [],
  )

  const nodes = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(net.pos, 3))
    g.setAttribute('hue', new THREE.BufferAttribute(net.hue, 1))
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(NODES).fill(1), 1))
    g.setAttribute('bright', new THREE.BufferAttribute(new Float32Array(NODES).fill(1), 1))
    return g
  }, [net])

  const lines = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(net.linePos, 3))
    g.setAttribute('hue', new THREE.BufferAttribute(net.lineHue, 1))
    return g
  }, [net])

  const sparks = useMemo(() => {
    const rand = rng(9)
    return Array.from({ length: SPARKS }, () => ({
      edge: Math.floor(rand() * net.edges.length),
      t: rand(),
      speed: 0.6 + rand() * 0.9,
      live: false,
    }))
  }, [net])

  const beads = useMemo(() => {
    const n = SPARKS * TAIL
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    g.setAttribute('hue', new THREE.BufferAttribute(new Float32Array(n).fill(0.7), 1))
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(n), 1))
    g.setAttribute('bright', new THREE.BufferAttribute(new Float32Array(n), 1))
    return g
  }, [])

  const mats = useMemo(() => {
    const glow = { value: 0 }
    return {
      line: material(lineVert, lineFrag, { ...shared, uOpacity: { value: 0.35 } }),
      dot: material(dotVert, dotFrag, { ...shared, uScale: { value: 1 } }),
      spark: material(dotVert, dotFrag, { ...shared, uScale: { value: 1 } }),
      heart: material(heartVert, heartFrag, { uTint: shared.uTint, uBase: shared.uBase, uGlow: glow }),
      glow,
    }
  }, [shared])

  const tmp = useMemo(() => new THREE.Vector3(), [])

  useFrame((state, dt) => {
    const o = outer.current
    const n = inner.current
    if (!o || !n) return
    const t = state.clock.elapsedTime
    const k = Math.min(1, dt * 3)

    const px = state.size.height * state.viewport.dpr
    mats.dot.uniforms.uScale.value = px * 0.03
    mats.spark.uniforms.uScale.value = px * 0.03

    shared.uTint.value.lerp(drive.reactor.color, Math.min(1, dt * 2.5))

    const level = drive.level
    const thinking = drive.spin > 2 ? 1 : 0
    eased.busy = ease(eased.busy, 0.2 + drive.listen * 0.4 + drive.speak * (0.3 + drive.voice * 1.5) + thinking * 1.0, k)
    eased.glow = ease(eased.glow, Math.max(drive.listen, drive.speak) * 0.5 + level * 0.8 + thinking * 0.5, k)
    eased.spin = ease(eased.spin, 0.08 + thinking * 0.35 + drive.speak * 0.06, Math.min(1, dt * 1.5))
    mats.glow.value = eased.glow * drive.reactor.intensity

    // Size: fills the reactor's place on screen; listening draws it in.
    const open = Math.min(1, drive.open / 1.6)
    const base = (fit / 0.6) * 1.42 * drive.reactor.scale
    o.scale.setScalar(base * (0.55 + 0.45 * open) * (1 + level * 0.06 - drive.listen * 0.04))
    o.visible = drive.reactor.visible
    n.rotation.y += dt * eased.spin * drive.reactor.spin
    n.rotation.x = Math.sin(t * 0.1) * 0.25
    n.rotation.z = Math.sin(t * 0.07) * 0.08

    // A shock wave per syllable: a jump in the voice level launches one.
    if (drive.speak > 0.5 && drive.voice - eased.lastVoice > 0.12) eased.shock = 0
    eased.lastVoice = ease(eased.lastVoice, drive.voice, Math.min(1, dt * 8))
    eased.shock = Math.min(1.4, eased.shock + dt * 1.4)
    const inward = drive.listen > drive.speak
    eased.wave = (eased.wave + dt * (0.3 + eased.busy * 0.3)) % 1
    const front = inward ? 1 - eased.wave : drive.speak > 0.3 ? eased.shock : eased.wave
    const amp = Math.max(drive.speak * (0.5 + drive.voice * 1.8), drive.listen * 0.7, thinking * 0.5)

    const size = nodes.getAttribute('size') as THREE.BufferAttribute
    const bright = nodes.getAttribute('bright') as THREE.BufferAttribute
    const form = Math.max(drive.form, 0.4)
    for (let i = 0; i < NODES; i++) {
      const b = Math.sin(t * 1.2 + net.phase[i]) * 0.5 + 0.5
      const w = Math.exp(-((net.rad[i] - front) ** 2) / 0.01) * amp
      size.array[i] = 2.2 + b * 0.8 + w * 3.5 + level * 1.2
      bright.array[i] = (0.6 + b * 0.4 + w * 1.3) * form * drive.reactor.intensity
    }
    size.needsUpdate = true
    bright.needsUpdate = true
    mats.line.uniforms.uOpacity.value = ease(mats.line.uniforms.uOpacity.value, (0.3 + eased.glow * 0.35) * form, k)

    const bp = beads.getAttribute('position') as THREE.BufferAttribute
    const bs = beads.getAttribute('size') as THREE.BufferAttribute
    const bb = beads.getAttribute('bright') as THREE.BufferAttribute
    const wanted = Math.round(SPARKS * Math.min(1, 0.1 + eased.busy * 0.5))
    sparks.forEach((s, idx) => {
      s.t += dt * s.speed * (0.6 + eased.busy * 1.2)
      if (s.t >= 1) {
        s.t = 0
        s.edge = Math.floor(Math.random() * net.edges.length)
        s.live = idx < wanted
      }
      const [a0, b0] = net.edges[s.edge]
      const aInner = net.rad[a0] < net.rad[b0]
      const [from, to] = inward ? (aInner ? [b0, a0] : [a0, b0]) : aInner ? [a0, b0] : [b0, a0]
      for (let j = 0; j < TAIL; j++) {
        const q = idx * TAIL + j
        tmp.copy(net.pts[from]).lerp(net.pts[to], Math.max(0, s.t - j * 0.03))
        tmp.toArray(bp.array as Float32Array, q * 3)
        bs.array[q] = (3.6 - j * 0.5) * (1 + level * 0.5)
        bb.array[q] = s.live ? Math.sin(s.t * Math.PI) * (1 - j / TAIL) * 1.6 * form : 0
      }
    })
    bp.needsUpdate = true
    bs.needsUpdate = true
    bb.needsUpdate = true
  })

  return (
    <group ref={outer}>
      <mesh material={mats.heart}>
        <planeGeometry args={[R * 2.4, R * 2.4]} />
      </mesh>
      <group ref={inner}>
        <lineSegments geometry={lines} material={mats.line} />
        <points geometry={nodes} material={mats.dot} />
        <points geometry={beads} material={mats.spark} />
      </group>
    </group>
  )
}
