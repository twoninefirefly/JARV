import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Drive } from './Scene'

/**
 * The light theme's figure: a neural network inside a glass sphere.
 *
 * Everything in the dark stage is additive light on black, which simply
 * vanishes on a pearl background. Here every part is drawn with ordinary
 * alpha blending in colours darker and more saturated than the page, so it
 * reads as an object sitting in daylight rather than a glow in the dark.
 *
 *   - neurons: soft discs that swell with the voice
 *   - synapses: thin links between near neighbours
 *   - pulses: bright beads running along the links. Few and slow while he
 *     waits, many while he thinks, inward while he listens, outward while he
 *     speaks, and carried by the voice level.
 *   - the glass: a Fresnel rim and a highlight, no fill, so the network is
 *     never behind frosted glass.
 */

const NODES = 230
const LINKS_PER_NODE = 3
const PULSES = 140
/** Radius of the network inside the sphere; the glass sits a little outside. */
const R = 0.98
const GLASS = 1.2

const PALETTE = ['#1fa6c9', '#6b5bd6', '#c99a3a', '#2f7fe0', '#9a5fd0'].map((c) => new THREE.Color(c))

/** Seeded so the network is the same shape every time it loads. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

type Net = {
  pos: Float32Array
  col: Float32Array
  phase: Float32Array
  edges: [number, number][]
  linePos: Float32Array
  lineCol: Float32Array
}

function buildNet(): Net {
  const rand = rng(29)
  const pts: THREE.Vector3[] = []
  // Denser toward the middle, like the reference: r = R * u^0.6.
  while (pts.length < NODES) {
    const v = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1)
    if (v.lengthSq() > 1 || v.lengthSq() < 0.0001) continue
    v.normalize().multiplyScalar(R * Math.pow(rand(), 0.6))
    pts.push(v)
  }
  const pos = new Float32Array(NODES * 3)
  const col = new Float32Array(NODES * 3)
  const phase = new Float32Array(NODES)
  pts.forEach((p, i) => {
    p.toArray(pos, i * 3)
    const c = PALETTE[Math.floor(rand() * PALETTE.length)]
    c.toArray(col, i * 3)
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
  const lineCol = new Float32Array(edges.length * 8)
  edges.forEach(([a, b], k) => {
    pts[a].toArray(linePos, k * 6)
    pts[b].toArray(linePos, k * 6 + 3)
    for (const [n, idx] of [
      [a, 0],
      [b, 1],
    ] as const) {
      lineCol[k * 8 + idx * 4] = col[n * 3]
      lineCol[k * 8 + idx * 4 + 1] = col[n * 3 + 1]
      lineCol[k * 8 + idx * 4 + 2] = col[n * 3 + 2]
      lineCol[k * 8 + idx * 4 + 3] = 0.5
    }
  })
  return { pos, col, phase, edges, linePos, lineCol }
}

const dotVert = /* glsl */ `
  attribute vec3 color;
  attribute float size;
  attribute float alpha;
  varying vec3 vColor;
  varying float vAlpha;
  uniform float uScale;
  void main() {
    vColor = color;
    vAlpha = alpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`

const dotFrag = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = dot(p, p);
    if (r > 1.0) discard;
    // A solid centre with a soft halo: a cell body, not a blur.
    float core = smoothstep(0.42, 0.18, r);
    float halo = (1.0 - r) * 0.35;
    float a = clamp(core + halo, 0.0, 1.0) * vAlpha;
    vec3 c = mix(vColor, vec3(1.0), core * 0.35);
    gl_FragColor = vec4(c, a);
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
  void main() {
    float ndv = max(dot(vN, vV), 0.0);
    float f = pow(1.0 - ndv, 4.0);
    // Thin-film colour round the edge: cyan to violet to gold by angle.
    float h = vN.y * 0.5 + 0.5;
    vec3 film = mix(mix(vec3(0.36, 0.72, 0.86), vec3(0.55, 0.48, 0.9), h), vec3(0.86, 0.72, 0.42), smoothstep(0.75, 1.0, 1.0 - h));
    vec3 rim = mix(film, uTint, uGlow * 0.5);
    // Window highlight, upper left — crisp, as on real glass.
    vec3 L = normalize(vec3(-0.55, 0.65, 0.55));
    float spec = pow(max(dot(reflect(-L, vN), vV), 0.0), 120.0);
    float a = f * (0.42 + uGlow * 0.3) + 0.03 + spec * 0.9;
    gl_FragColor = vec4(mix(rim, vec3(1.0), clamp(spec * 1.5, 0.0, 1.0)), clamp(a, 0.0, 0.92));
  }
`

export function Neural({ drive }: { drive: Drive }) {
  const net = useMemo(buildNet, [])
  const group = useRef<THREE.Group>(null)

  const nodes = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(net.pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(net.col, 3))
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(NODES).fill(1), 1))
    g.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(NODES).fill(0.9), 1))
    return g
  }, [net])

  const lines = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(net.linePos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(net.lineCol, 4))
    return g
  }, [net])

  /** Each pulse: which edge, how far along, how fast, which way. */
  const pulses = useMemo(() => {
    const rand = rng(7)
    return Array.from({ length: PULSES }, () => ({
      edge: Math.floor(rand() * net.edges.length),
      t: rand(),
      speed: 0.35 + rand() * 0.6,
      live: rand() < 0.3,
    }))
  }, [net])

  const beads = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PULSES * 3), 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(PULSES * 3), 3))
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(PULSES), 1))
    g.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(PULSES), 1))
    return g
  }, [])

  const dotMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: dotVert,
        fragmentShader: dotFrag,
        uniforms: { uScale: { value: 1 } },
        transparent: true,
        depthWrite: false,
      }),
    [],
  )
  const beadMat = useMemo(() => dotMat.clone(), [dotMat])
  const lineMat = useMemo(
    () => new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }),
    [],
  )
  const glassMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: glassVert,
        fragmentShader: glassFrag,
        uniforms: { uGlow: { value: 0 }, uTint: { value: new THREE.Color('#6b5bd6') } },
        transparent: true,
        depthWrite: false,
      }),
    [],
  )

  const tmp = useMemo(() => new THREE.Vector3(), [])
  const tmp2 = useMemo(() => new THREE.Vector3(), [])

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime
    const g = group.current
    if (!g) return
    // Sized to the canvas: points are in pixels, the world is not.
    const px = state.size.height * state.viewport.dpr
    dotMat.uniforms.uScale.value = px * 0.018
    beadMat.uniforms.uScale.value = px * 0.018

    const form = drive.form
    const level = drive.level
    const open = Math.min(1, drive.open / 1.6)
    const s = (0.82 + 0.18 * open) * drive.reactor.scale * (1 + level * 0.05)
    g.scale.setScalar(s)
    g.visible = drive.reactor.visible
    g.rotation.y += dt * 0.06 * (0.6 + drive.spin * 0.35) * drive.reactor.spin
    g.rotation.x = Math.sin(t * 0.11) * 0.12

    // Neurons breathe on their own phase and swell with the voice.
    const size = nodes.getAttribute('size') as THREE.BufferAttribute
    const alpha = nodes.getAttribute('alpha') as THREE.BufferAttribute
    for (let i = 0; i < NODES; i++) {
      const b = Math.sin(t * 1.3 + net.phase[i]) * 0.5 + 0.5
      size.array[i] = 2.6 + b * 1.0 + level * 2.8
      alpha.array[i] = (0.55 + b * 0.35) * (0.25 + 0.75 * Math.max(form, 0.35))
    }
    size.needsUpdate = true
    alpha.needsUpdate = true
    lineMat.opacity = 0.65 + level * 0.35

    // How busy the network is, by what he is doing.
    const busy = 0.25 + drive.listen * 0.4 + drive.speak * (0.4 + drive.voice * 1.6) + (drive.spin > 2 ? 0.7 : 0)
    // Listening runs the pulses inward, speaking outward.
    const dir = drive.listen > drive.speak ? -1 : 1
    const bp = beads.getAttribute('position') as THREE.BufferAttribute
    const bc = beads.getAttribute('color') as THREE.BufferAttribute
    const bs = beads.getAttribute('size') as THREE.BufferAttribute
    const ba = beads.getAttribute('alpha') as THREE.BufferAttribute
    const wanted = Math.round(PULSES * Math.min(1, busy * 0.6))
    pulses.forEach((p, k) => {
      p.t += dt * p.speed * (0.4 + busy)
      if (p.t >= 1) {
        p.t = 0
        p.edge = Math.floor(Math.random() * net.edges.length)
        p.live = k < wanted
      }
      const [a0, b0] = net.edges[p.edge]
      // Outward means from the node nearer the centre to the farther one.
      const da = net.pos[a0 * 3] ** 2 + net.pos[a0 * 3 + 1] ** 2 + net.pos[a0 * 3 + 2] ** 2
      const db = net.pos[b0 * 3] ** 2 + net.pos[b0 * 3 + 1] ** 2 + net.pos[b0 * 3 + 2] ** 2
      const inner = da < db ? a0 : b0
      const outer = da < db ? b0 : a0
      const [from, to] = dir > 0 ? [inner, outer] : [outer, inner]
      tmp
        .set(net.pos[from * 3], net.pos[from * 3 + 1], net.pos[from * 3 + 2])
        .lerp(tmp2.set(net.pos[to * 3], net.pos[to * 3 + 1], net.pos[to * 3 + 2]), p.t)
      tmp.toArray(bp.array as Float32Array, k * 3)
      bc.array[k * 3] = net.col[to * 3]
      bc.array[k * 3 + 1] = net.col[to * 3 + 1]
      bc.array[k * 3 + 2] = net.col[to * 3 + 2]
      const fade = Math.sin(p.t * Math.PI)
      bs.array[k] = 4 + level * 3.5
      ba.array[k] = p.live ? fade * form : 0
    })
    bp.needsUpdate = true
    bc.needsUpdate = true
    bs.needsUpdate = true
    ba.needsUpdate = true

    const glow = Math.max(drive.listen, drive.speak) * 0.6 + level * 0.6
    glassMat.uniforms.uGlow.value += (glow - glassMat.uniforms.uGlow.value) * Math.min(1, dt * 4)
    ;(glassMat.uniforms.uTint.value as THREE.Color).lerp(drive.reactor.color, Math.min(1, dt * 2))
  })

  return (
    <group ref={group}>
      <lineSegments geometry={lines} material={lineMat} />
      <points geometry={nodes} material={dotMat} />
      <points geometry={beads} material={beadMat} />
      <mesh material={glassMat} renderOrder={2}>
        <sphereGeometry args={[GLASS, 64, 48]} />
      </mesh>
    </group>
  )
}
