import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Drive } from './Scene'
import { CAMERA_Z } from './layout'

/**
 * The light theme's figure: a neural network suspended in a glass sphere.
 *
 * Restraint over spectacle. Layers, back to front:
 *
 *   - aura: a soft, slowly turning field of colour deep inside the glass —
 *     the part that says "alive". It brightens and quickens with the voice.
 *   - synapses: hairline links, fading with depth so the network has
 *     atmosphere instead of reading as a flat drawing.
 *   - neurons: small pearls with a white heart. A wave of light runs through
 *     them while he speaks (outward) or listens (inward).
 *   - signals: a few soft beads with tails sliding along the links.
 *   - glass: studio reflections — a softbox, a strip light and a horizon — a
 *     thin-film edge, a hairline silhouette and a caustic at the foot. No
 *     fill, so the network is never seen through fog.
 *
 * Everything uses ordinary alpha blending so it reads on a pale page.
 */

const NODES = 170
const LINKS_PER_NODE = 3
const SIGNALS = 46
const TAIL = 5
/** Radius of the network; the glass sits outside it. */
const R = 0.9
const GLASS = 1.16

/** A tight, cool palette with one warm note — not a rainbow. */
const PALETTE = ['#3d7bf0', '#5a63e6', '#2aa3d8', '#7b6cf0', '#3d7bf0', '#d6a45a'].map(
  (c) => new THREE.Color(c),
)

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
  col: Float32Array
  rad: Float32Array
  phase: Float32Array
  edges: [number, number][]
  linePos: Float32Array
  lineCol: Float32Array
}

function buildNet(): Net {
  const rand = rng(29)
  const pts: THREE.Vector3[] = []
  // Two populations: a shell that gives the cloud its round silhouette, and
  // an interior that thickens toward the middle.
  for (let i = 0; i < NODES; i++) {
    const shell = i < NODES * 0.45
    const u = rand() * 2 - 1
    const th = rand() * Math.PI * 2
    const s = Math.sqrt(1 - u * u)
    const dir = new THREE.Vector3(s * Math.cos(th), u, s * Math.sin(th))
    const r = shell ? R * (0.86 + rand() * 0.14) : R * Math.pow(rand(), 0.7) * 0.85
    pts.push(dir.multiplyScalar(r))
  }
  const pos = new Float32Array(NODES * 3)
  const col = new Float32Array(NODES * 3)
  const rad = new Float32Array(NODES)
  const phase = new Float32Array(NODES)
  pts.forEach((p, i) => {
    p.toArray(pos, i * 3)
    PALETTE[Math.floor(rand() * PALETTE.length)].toArray(col, i * 3)
    rad[i] = p.length() / R
    phase[i] = rand() * Math.PI * 2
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
  const lineCol = new Float32Array(edges.length * 6)
  edges.forEach(([a, b], k) => {
    pts[a].toArray(linePos, k * 6)
    pts[b].toArray(linePos, k * 6 + 3)
    for (let c = 0; c < 3; c++) {
      lineCol[k * 6 + c] = col[a * 3 + c]
      lineCol[k * 6 + 3 + c] = col[b * 3 + c]
    }
  })
  return { pts, pos, col, rad, phase, edges, linePos, lineCol }
}

/** Shared depth fade: 1 at the front of the sphere, ~0.2 at the back. */
const depthGlsl = /* glsl */ `
  uniform float uNear;
  uniform float uFar;
  float depthFade(vec4 mv) {
    float d = clamp((-mv.z - uNear) / (uFar - uNear), 0.0, 1.0);
    return mix(1.0, 0.18, d);
  }
`

const lineVert = /* glsl */ `
  attribute vec3 color;
  varying vec3 vColor;
  varying float vFade;
  ${depthGlsl}
  void main() {
    vColor = color;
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
    gl_FragColor = vec4(mix(vColor, vec3(0.82, 0.87, 0.97), 0.35), uOpacity * vFade);
  }
`

const dotVert = /* glsl */ `
  attribute vec3 color;
  attribute float size;
  attribute float alpha;
  attribute float glow;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlow;
  uniform float uScale;
  ${depthGlsl}
  void main() {
    vColor = color;
    vGlow = glow;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float f = depthFade(mv);
    vAlpha = alpha * f;
    gl_PointSize = size * uScale / -mv.z * mix(0.7, 1.0, f);
    gl_Position = projectionMatrix * mv;
  }
`
const dotFrag = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlow;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    // A pearl: crisp body, white heart, soft halo that grows with the glow.
    float body = smoothstep(0.56, 0.42, r);
    float heart = smoothstep(0.3, 0.0, r);
    float halo = pow(1.0 - r, 2.0) * (0.18 + vGlow * 0.55);
    vec3 c = mix(vColor, vec3(1.0), heart * (0.55 + vGlow * 0.4));
    float a = clamp(body + halo, 0.0, 1.0) * vAlpha;
    gl_FragColor = vec4(c, a);
  }
`

/** A billboard quad, so the aura stays round whichever way the group turns. */
const auraVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy;
    gl_Position = projectionMatrix * mv;
  }
`
const auraFrag = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uEnergy;
  uniform vec3 uTint;
  vec3 blob(vec2 p, vec2 c, float r, vec3 col) {
    float d = length(p - c);
    return col * exp(-d * d / (r * r));
  }
  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float t = uTime * (0.18 + uEnergy * 0.5);
    vec3 c = vec3(0.0);
    c += blob(vUv, 0.38 * vec2(cos(t), sin(t * 1.3)), 0.55, vec3(0.30, 0.55, 1.0));
    c += blob(vUv, 0.42 * vec2(cos(t * 0.8 + 2.1), sin(t + 1.0)), 0.5, vec3(0.62, 0.42, 1.0));
    c += blob(vUv, 0.35 * vec2(cos(t * 1.1 + 4.0), sin(t * 0.7 + 3.0)), 0.45, vec3(0.25, 0.85, 0.95));
    c += blob(vUv, 0.3 * vec2(cos(t * 0.6 + 1.0), sin(t * 0.9 + 5.0)), 0.4, vec3(1.0, 0.55, 0.78));
    c = mix(c, uTint * length(c), 0.25);
    float edge = smoothstep(1.0, 0.55, r);
    float a = clamp(length(c) * 0.5, 0.0, 1.0) * edge * (0.3 + uEnergy * 0.45);
    gl_FragColor = vec4(normalize(c + 1e-4) * 0.95, a);
  }
`

const glassVert = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`
const glassFrag = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  uniform float uGlow;
  uniform vec3 uTint;
  // A softbox reflected in the glass: a rounded rectangle in reflection space.
  float box(vec3 R, vec3 c, vec2 size, float soft) {
    vec2 q = abs(R.xy - c.xy) - size;
    float s = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    return smoothstep(soft, 0.0, s) * step(0.0, R.z);
  }
  void main() {
    vec3 N = normalize(vN);
    vec3 V = normalize(vV);
    float ndv = max(dot(N, V), 0.0);
    vec3 R = reflect(-V, N);

    float fres = pow(1.0 - ndv, 5.0);
    // Thin film: a hairline of colour right at the edge, cool above, warm below.
    float h = N.y * 0.5 + 0.5;
    vec3 film = mix(vec3(0.93, 0.86, 0.95), mix(vec3(0.55, 0.7, 1.0), vec3(0.72, 0.6, 1.0), h), smoothstep(0.1, 0.6, h));
    film = mix(film, uTint, uGlow * 0.35);

    // Studio: a key softbox upper left, a strip on the right, a horizon.
    float key = box(R, vec3(-0.5, 0.55, 0.65), vec2(0.07, 0.04), 0.16) * 0.75;
    float strip = box(R, vec3(0.66, 0.1, 0.7), vec2(0.012, 0.22), 0.09) * 0.35;
    float horizon = smoothstep(0.06, 0.0, abs(R.y + 0.1)) * 0.06 * (1.0 - ndv);
    float refl = key + strip + horizon;

    // A caustic: the sphere focusing light onto its own foot.
    float caustic = smoothstep(0.35, 0.0, length(vec2(N.x, N.y + 0.82))) * (1.0 - fres) * 0.12;

    float edge = smoothstep(0.0, 0.08, ndv);
    float a = fres * 0.55 * edge + refl * 0.85 + caustic + 0.015 + uGlow * fres * 0.25;
    vec3 col = mix(film, vec3(1.0), clamp(refl * 1.2 + caustic * 3.0, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
  }
`

/** A hairline just outside the glass: the silhouette, drawn cleanly. */
const rimFrag = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  uniform float uGlow;
  uniform vec3 uTint;
  void main() {
    float ndv = abs(dot(normalize(vN), normalize(vV)));
    float line = smoothstep(0.09, 0.0, ndv);
    vec3 c = mix(vec3(0.55, 0.62, 0.75), uTint, 0.3 + uGlow * 0.4);
    gl_FragColor = vec4(c, line * (0.4 + uGlow * 0.3));
  }
`

const ease = (from: number, to: number, k: number) => from + (to - from) * k

function depthUniforms() {
  return { uNear: { value: CAMERA_Z - GLASS }, uFar: { value: CAMERA_Z + GLASS } }
}

function pointMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: dotVert,
    fragmentShader: dotFrag,
    uniforms: { uScale: { value: 1 }, ...depthUniforms() },
    transparent: true,
    depthWrite: false,
  })
}

export function Neural({ drive }: { drive: Drive }) {
  const net = useMemo(buildNet, [])
  const group = useRef<THREE.Group>(null)
  const inner = useRef<THREE.Group>(null)
  const eased = useMemo(() => ({ busy: 0.3, glow: 0, wave: 0, spin: 0.05 }), [])

  const nodes = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(net.pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(net.col, 3))
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(NODES).fill(1), 1))
    g.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(NODES).fill(1), 1))
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(NODES), 1))
    return g
  }, [net])

  const lines = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(net.linePos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(net.lineCol, 3))
    return g
  }, [net])

  const signals = useMemo(() => {
    const rand = rng(7)
    return Array.from({ length: SIGNALS }, () => ({
      edge: Math.floor(rand() * net.edges.length),
      t: rand(),
      speed: 0.25 + rand() * 0.35,
      live: false,
    }))
  }, [net])

  const beads = useMemo(() => {
    const n = SIGNALS * TAIL
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(n), 1))
    g.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(n), 1))
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1))
    return g
  }, [])

  const mats = useMemo(() => {
    const glassU = { uGlow: { value: 0 }, uTint: { value: new THREE.Color('#5a63e6') } }
    return {
      dot: pointMaterial(),
      bead: pointMaterial(),
      line: new THREE.ShaderMaterial({
        vertexShader: lineVert,
        fragmentShader: lineFrag,
        uniforms: { uOpacity: { value: 0.3 }, ...depthUniforms() },
        transparent: true,
        depthWrite: false,
      }),
      aura: new THREE.ShaderMaterial({
        vertexShader: auraVert,
        fragmentShader: auraFrag,
        uniforms: {
          uTime: { value: 0 },
          uEnergy: { value: 0 },
          uTint: { value: new THREE.Color('#5a63e6') },
        },
        transparent: true,
        depthWrite: false,
      }),
      glass: new THREE.ShaderMaterial({
        vertexShader: glassVert,
        fragmentShader: glassFrag,
        uniforms: glassU,
        transparent: true,
        depthWrite: false,
      }),
      rim: new THREE.ShaderMaterial({
        vertexShader: glassVert,
        fragmentShader: rimFrag,
        uniforms: glassU,
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
      }),
    }
  }, [])

  const tmp = useMemo(() => new THREE.Vector3(), [])

  useFrame((state, dt) => {
    const g = group.current
    const n = inner.current
    if (!g || !n) return
    const t = state.clock.elapsedTime
    const k = Math.min(1, dt * 3)

    const px = state.size.height * state.viewport.dpr
    mats.dot.uniforms.uScale.value = px * 0.03
    mats.bead.uniforms.uScale.value = px * 0.03

    const level = drive.level
    const form = drive.form
    const thinking = drive.spin > 2 ? 1 : 0
    eased.busy = ease(
      eased.busy,
      0.15 + drive.listen * 0.35 + drive.speak * (0.3 + drive.voice * 1.4) + thinking * 0.8,
      k,
    )
    eased.glow = ease(eased.glow, Math.max(drive.listen, drive.speak) * 0.7 + level * 0.5 + thinking * 0.3, k)
    eased.spin = ease(eased.spin, 0.05 + thinking * 0.1 + drive.speak * 0.04, Math.min(1, dt * 1.2))

    // The sphere floats; the network turns inside it at its own pace.
    const open = Math.min(1, drive.open / 1.6)
    g.scale.setScalar((0.9 + 0.1 * open) * drive.reactor.scale * (1 + level * 0.025))
    g.visible = drive.reactor.visible
    g.position.y = Math.sin(t * 0.5) * 0.025
    n.rotation.y += dt * eased.spin * drive.reactor.spin
    n.rotation.x = Math.sin(t * 0.09) * 0.18
    n.rotation.z = Math.cos(t * 0.07) * 0.06

    // A wave of light through the neurons: outward when he speaks, inward
    // when he listens. Its strength follows the voice.
    const inward = drive.listen > drive.speak
    eased.wave = (eased.wave + dt * (0.35 + eased.busy * 0.4)) % 1
    const front = inward ? 1 - eased.wave : eased.wave
    const waveAmp = Math.max(drive.speak * (0.35 + drive.voice * 1.5), drive.listen * 0.6, thinking * 0.4)

    const size = nodes.getAttribute('size') as THREE.BufferAttribute
    const alpha = nodes.getAttribute('alpha') as THREE.BufferAttribute
    const glow = nodes.getAttribute('glow') as THREE.BufferAttribute
    for (let i = 0; i < NODES; i++) {
      const b = Math.sin(t * 0.9 + net.phase[i]) * 0.5 + 0.5
      const w = Math.exp(-((net.rad[i] - front) ** 2) / 0.012) * waveAmp
      size.array[i] = 2.0 + b * 0.5 + w * 2.2
      alpha.array[i] = (0.75 + b * 0.25) * (0.2 + 0.8 * Math.max(form, 0.3))
      glow.array[i] = Math.min(1, w + b * 0.1)
    }
    size.needsUpdate = true
    alpha.needsUpdate = true
    glow.needsUpdate = true
    mats.line.uniforms.uOpacity.value = ease(mats.line.uniforms.uOpacity.value, 0.2 + eased.glow * 0.18, k)

    // Signals: soft beads with tails, more of them the busier he is.
    const bp = beads.getAttribute('position') as THREE.BufferAttribute
    const bc = beads.getAttribute('color') as THREE.BufferAttribute
    const bs = beads.getAttribute('size') as THREE.BufferAttribute
    const ba = beads.getAttribute('alpha') as THREE.BufferAttribute
    const wanted = Math.round(SIGNALS * Math.min(1, 0.12 + eased.busy * 0.55))
    signals.forEach((p, idx) => {
      p.t += dt * p.speed * (0.5 + eased.busy)
      if (p.t >= 1) {
        p.t = 0
        p.edge = Math.floor(Math.random() * net.edges.length)
        p.live = idx < wanted
      }
      const [a0, b0] = net.edges[p.edge]
      const aInner = net.rad[a0] < net.rad[b0]
      const [from, to] = inward ? (aInner ? [b0, a0] : [a0, b0]) : aInner ? [a0, b0] : [b0, a0]
      const fa = net.pts[from]
      const tb = net.pts[to]
      for (let j = 0; j < TAIL; j++) {
        const q = idx * TAIL + j
        tmp.copy(fa).lerp(tb, Math.max(0, p.t - j * 0.035))
        tmp.toArray(bp.array as Float32Array, q * 3)
        bc.array[q * 3] = net.col[to * 3]
        bc.array[q * 3 + 1] = net.col[to * 3 + 1]
        bc.array[q * 3 + 2] = net.col[to * 3 + 2]
        bs.array[q] = (3.0 - j * 0.45) * (1 + level * 0.6)
        ba.array[q] = p.live ? Math.sin(p.t * Math.PI) * (1 - j / TAIL) * form : 0
      }
    })
    bp.needsUpdate = true
    bc.needsUpdate = true
    bs.needsUpdate = true
    ba.needsUpdate = true

    mats.aura.uniforms.uTime.value = t
    mats.aura.uniforms.uEnergy.value = eased.glow
    ;(mats.aura.uniforms.uTint.value as THREE.Color).lerp(drive.reactor.color, Math.min(1, dt * 2))
    mats.glass.uniforms.uGlow.value = eased.glow
    ;(mats.glass.uniforms.uTint.value as THREE.Color).lerp(drive.reactor.color, Math.min(1, dt * 2))
  })

  return (
    <group ref={group}>
      <mesh material={mats.aura} renderOrder={0}>
        <planeGeometry args={[GLASS * 1.7, GLASS * 1.7]} />
      </mesh>
      <group ref={inner}>
        <lineSegments geometry={lines} material={mats.line} renderOrder={1} />
        <points geometry={nodes} material={mats.dot} renderOrder={2} />
        <points geometry={beads} material={mats.bead} renderOrder={3} />
      </group>
      <mesh material={mats.rim} renderOrder={4} scale={1.004}>
        <sphereGeometry args={[GLASS, 96, 64]} />
      </mesh>
      <mesh material={mats.glass} renderOrder={5}>
        <sphereGeometry args={[GLASS, 96, 64]} />
      </mesh>
    </group>
  )
}
