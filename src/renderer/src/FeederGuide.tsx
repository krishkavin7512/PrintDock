import { useEffect, useRef, useState } from 'react'

/* ======================================================================
 * Scan, other sides: how to put the stack back, drawn on the PIXMA G4780.
 *
 * The G4780's document tray lies flat on top of the scanner, with the feeder
 * at its LEFT end. Pages go in face up, top edge first, moving left; they
 * come out under the tray moving right, face down, top edge pointing right.
 * For the other sides: pull the stack out as it lies (the other sides are
 * already facing up), turn it around so the top edge points left, and push
 * it into the feeder.
 *
 * Drawn from a small 3-D model in millimetres (Canon's 416 x 363 x 212 mm
 * body) with an oblique projection. The stack is moved every frame by
 * recomputing its affine transform, and is drawn in one of three layers:
 * under the tray, on the tray (below the feeder housing), or above it all.
 * ==================================================================== */

const W = 416, D = 363, H = 212
const A = 0.6, B = 0.3, C = 0.22, E = 0.6, OX = 22, OY = 312
type V3 = [number, number, number]
const P = (u: number, v: number, z: number): [number, number] => [OX + u * A + v * B, OY - v * C - z * E]
const pts = (...ps: V3[]): string => ps.map((p) => P(...p).map((n) => n.toFixed(1)).join(',')).join(' ')
const top = (u0: number, u1: number, v0: number, v1: number, z: number): string => pts([u0, v0, z], [u1, v0, z], [u1, v1, z], [u0, v1, z])
const front = (u0: number, u1: number, z0: number, z1: number, v = 0): string => pts([u0, v, z0], [u1, v, z0], [u1, v, z1], [u0, v, z1])
const side = (u: number, v0: number, v1: number, z0: number, z1: number): string => pts([u, v0, z0], [u, v1, z0], [u, v1, z1], [u, v0, z1])

// Document feeder layout.
const FEED_U0 = 12, FEED_U1 = 118 // feeder housing (left end)
const TRAY_U1 = 404 // right end of the document tray
const TRAY_Z = H + 16 // tray surface
const HOUSING_Z = H + 50

// A4 lying sideways: local x = length (top edge at +x), local y = width.
const SL = 297, SW = 210

interface Pose { u: number; v: number; z: number; turn: number }
// Turn 0 = top edge pointing right; PI = pointing left (into the feeder).
const IN_SLOT: Pose = { u: 292, v: 172, z: H + 4, turn: 0 } // sticks out past the right end of the tray
const PULLED: Pose = { u: 336, v: 128, z: H + 4, turn: 0 }
const LIFTED: Pose = { u: 330, v: 70, z: H + 118, turn: 0 }
const TURNED: Pose = { u: 292, v: 80, z: H + 128, turn: Math.PI }
const OVER_TRAY: Pose = { u: 262, v: 172, z: TRAY_Z + 46, turn: Math.PI }
const ON_TRAY: Pose = { u: 262, v: 172, z: TRAY_Z + 1.5, turn: Math.PI }
const PUSHED: Pose = { u: 230, v: 172, z: TRAY_Z + 1.5, turn: Math.PI }

const LOOP_MS = 10000
const KEYS: { t: number; pose: Pose; step: number }[] = [
  { t: 0, pose: IN_SLOT, step: 0 },
  { t: 0.07, pose: IN_SLOT, step: 0 },
  { t: 0.19, pose: PULLED, step: 0 },
  { t: 0.31, pose: LIFTED, step: 0 },
  { t: 0.5, pose: TURNED, step: 1 },
  { t: 0.63, pose: OVER_TRAY, step: 2 },
  { t: 0.71, pose: ON_TRAY, step: 2 },
  { t: 0.81, pose: PUSHED, step: 2 },
  { t: 1, pose: PUSHED, step: 2 }
]
const ease = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)
const mix = (a: Pose, b: Pose, k: number): Pose => ({ u: a.u + (b.u - a.u) * k, v: a.v + (b.v - a.v) * k, z: a.z + (b.z - a.z) * k, turn: a.turn + (b.turn - a.turn) * k })

function poseAt(t: number): { pose: Pose; step: number } {
  for (let i = 1; i < KEYS.length; i++) {
    if (t <= KEYS[i].t) {
      const a = KEYS[i - 1], b = KEYS[i]
      return { pose: mix(a.pose, b.pose, ease((t - a.t) / Math.max(1e-6, b.t - a.t))), step: a.step }
    }
  }
  return { pose: PUSHED, step: 2 }
}

/** Places a flat sheet (local x = length, y = width, +y towards you) at a pose. */
function sheetMatrix(p: Pose, lift: number, z = p.z): string {
  const c = Math.cos(p.turn), s = Math.sin(p.turn)
  const ex = [A * c + B * s, -C * s]
  const ey = [A * s - B * c, C * c]
  const [x, y] = P(p.u, p.v, z + lift)
  return `matrix(${ex[0].toFixed(4)} ${ex[1].toFixed(4)} ${ey[0].toFixed(4)} ${ey[1].toFixed(4)} ${x.toFixed(2)} ${y.toFixed(2)})`
}

function Sheet({ label }: { label: boolean }): React.JSX.Element {
  return (
    <g>
      <rect x={-SL / 2} y={-SW / 2} width={SL} height={SW} rx={3} fill="#ffffff" stroke="#8f989d" strokeWidth={2.2} />
      {label && (
        <>
          {/* Text lines run across the page; the top of the page is at +x. */}
          {Array.from({ length: 10 }, (_, i) => (
            <rect key={i} x={SL / 2 - 72 - i * 20} y={-SW / 2 + 24} width={7} height={i % 4 === 3 ? 92 : 162} rx={3} fill="#cdd3d7" />
          ))}
          <path d={`M ${SL / 2 - 8} 0 l -26 -19 v 11 h -30 v 16 h 30 v 11 z`} fill="var(--accent)" />
          <text x={-32} y={-(SL / 2 - 66)} transform="rotate(90)" fontSize={22} fontWeight={800} fill="var(--accent)" letterSpacing={1}>TOP</text>
        </>
      )}
    </g>
  )
}

type Layer = 'under' | 'tray' | 'above'
const layerOf = (p: Pose): Layer => (p.z < TRAY_Z - 1 ? 'under' : p.z < TRAY_Z + 4 ? 'tray' : 'above')

export function FeederTurnAnimation({ sheets }: { sheets: number }): React.JSX.Element {
  const groups = useRef<Record<Layer, (SVGGElement | null)[]>>({ under: [], tray: [], above: [] })
  const shadow = useRef<SVGGElement | null>(null)
  const [step, setStep] = useState(0)

  useEffect(() => {
    const place = (pose: Pose, fade: number): void => {
      const layer = layerOf(pose)
      for (const name of ['under', 'tray', 'above'] as Layer[]) {
        groups.current[name].forEach((g, i) => {
          if (!g) return
          g.setAttribute('transform', sheetMatrix(pose, i * 2.6))
          g.style.display = name === layer ? '' : 'none'
          g.style.opacity = String(fade)
        })
      }
      // Soft shadow on whatever surface is below the stack while it's in the air.
      const ground = pose.u > FEED_U1 && pose.u < TRAY_U1 && pose.v > 40 && pose.v < 304 ? TRAY_Z : H
      const height = pose.z - ground
      if (shadow.current) {
        shadow.current.setAttribute('transform', sheetMatrix({ ...pose, u: pose.u + 6, v: pose.v - 4 }, 0, ground + 0.5))
        shadow.current.style.opacity = layer === 'above' ? String(Math.max(0, 0.22 - height / 900) * fade) : '0'
      }
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { place(PUSHED, 1); setStep(2); return }
    let raf = 0, last = -1
    const start = performance.now()
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame)
      const svg = groups.current.above[0]?.ownerSVGElement
      if (!svg || svg.getBoundingClientRect().width === 0) return // tab hidden
      const t = ((now - start) % LOOP_MS) / LOOP_MS
      const { pose, step: s } = poseAt(t)
      const fade = t < 0.04 ? t / 0.04 : t > 0.95 ? (1 - t) / 0.05 : 1
      place(pose, fade)
      if (s !== last) { last = s; setStep(s) }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  const stack = (layer: Layer): React.JSX.Element[] =>
    [0, 1, 2].map((i) => (
      <g key={`${layer}${i}`} ref={(el) => { groups.current[layer][i] = el }} transform={sheetMatrix(IN_SLOT, i * 2.6)} style={{ display: layer === 'under' ? '' : 'none' }}>
        <Sheet label={i === 2} />
      </g>
    ))

  const ink: [string, number, number, number][] = [['#1ea7d8', 326, 340, 0.82], ['#d6378e', 348, 362, 0.78], ['#f3c53a', 370, 384, 0.8]]

  return (
    <div className="fg-wrap">
      <svg className="fg-art" viewBox="0 0 400 330" role="img" aria-label="Pull the stack out from under the document tray, turn it around so the top edge points left, and push it into the feeder on the left">
        <defs>
          <linearGradient id="fg-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fbfbfc" /><stop offset="1" stopColor="#e9ecee" /></linearGradient>
          <linearGradient id="fg-side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#d9dde0" /><stop offset="1" stopColor="#c4c9cc" /></linearGradient>
          <linearGradient id="fg-top" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#eef0f2" /><stop offset="1" stopColor="#e1e5e8" /></linearGradient>
          <linearGradient id="fg-screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#62a8ef" /><stop offset="1" stopColor="#1b4b85" /></linearGradient>
          <radialGradient id="fg-floor"><stop offset="0" stopColor="#000" stopOpacity="0.32" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
        </defs>
        <ellipse cx={P(W / 2, D / 2, 0)[0] + 8} cy={P(W / 2, D / 2, 0)[1] + 12} rx={196} ry={44} fill="url(#fg-floor)" />

        {/* ---------- body ---------- */}
        <polygon points={side(W, 0, D, 0, H)} fill="url(#fg-side)" stroke="#aab1b5" strokeWidth={1} />
        <polygon points={front(0, W, 0, H)} fill="url(#fg-front)" stroke="#b7bec2" strokeWidth={1} />
        <polygon points={top(0, W, 0, D, H)} fill="url(#fg-top)" stroke="#b7bec2" strokeWidth={1} />
        {/* scanner unit seam, side vents, rear paper tray cover */}
        <polyline points={pts([0, 0, H - 36], [W, 0, H - 36], [W, D, H - 36])} fill="none" stroke="#c6ccd0" strokeWidth={1.3} />
        {[0, 1, 2, 3, 4].map((i) => <polygon key={i} points={side(W + 0.5, 210 + i * 18, 222 + i * 18, 40, 120)} fill="#b9c0c4" opacity={0.6} />)}
        <polygon points={pts([20, 318, H], [W - 20, 318, H], [W - 20, D, H + 16], [20, D, H + 16])} fill="#dfe3e6" stroke="#b7bec2" strokeWidth={1} />

        {/* ---------- front: black tank, control panel, paper output, colour tanks ---------- */}
        <polygon points={front(12, 36, 26, 104, -0.6)} fill="#fff" stroke="#b4bbbf" strokeWidth={0.9} />
        <polygon points={front(15, 33, 29, 84, -1)} fill="#232323" />
        <polygon points={front(104, 304, 96, 178, -0.6)} fill="#eef1f3" stroke="#c3c9cd" strokeWidth={1} />
        <polygon points={front(172, 236, 104, 168, -1)} fill="url(#fg-screen)" stroke="#164070" strokeWidth={0.8} />
        {[0, 1, 2].flatMap((c) => [0, 1].map((r) => (
          <polygon key={`${c}${r}`} points={front(180 + c * 19, 192 + c * 19, 146 - r * 24, 158 - r * 24, -1.2)} fill={['#ffffff', '#ffd36b', '#9be6b4', '#ffb0c8', '#bfe0ff', '#ffffff'][c * 2 + r]} opacity={0.9} />
        )))}
        {[[126, 156], [126, 128], [152, 142]].map(([u, z], i) => <circle key={i} cx={P(u, -1, z)[0]} cy={P(u, -1, z)[1]} r={4.2} fill="#cfd5d9" stroke="#b4bbbf" strokeWidth={0.6} />)}
        {[[262, 156], [262, 128], [286, 142]].map(([u, z], i) => <circle key={i} cx={P(u, -1, z)[0]} cy={P(u, -1, z)[1]} r={4.2} fill={i === 2 ? '#e05a5a' : '#cfd5d9'} stroke="#b4bbbf" strokeWidth={0.6} />)}
        <circle cx={P(292, -1, 112)[0]} cy={P(292, -1, 112)[1]} r={2.6} fill="#46c36b" />
        <polygon points={front(110, 300, 34, 72, -0.4)} fill="#353c40" />
        <polygon points={front(116, 294, 38, 46, -0.6)} fill="#4a5256" />
        <polygon points={pts([118, -74, 34], [292, -74, 34], [300, 0, 38], [110, 0, 38])} fill="#e3e7ea" stroke="#b4bbbf" strokeWidth={1} />
        <polygon points={pts([170, -74, 34], [240, -74, 34], [240, -74, 46], [170, -74, 46])} fill="#d3d8db" stroke="#b4bbbf" strokeWidth={0.8} />
        {ink.map(([color, u0, u1, level]) => (
          <g key={color}>
            <polygon points={front(u0, u1, 22, 96, -0.6)} fill="#fff" stroke="#b4bbbf" strokeWidth={0.9} />
            <polygon points={front(u0 + 2, u1 - 2, 25, 25 + 66 * level, -1)} fill={color} />
            <line x1={P(u0 + 2, -1.2, 34)[0]} y1={P(u0 + 2, -1.2, 34)[1]} x2={P(u1 - 2, -1.2, 34)[0]} y2={P(u1 - 2, -1.2, 34)[1]} stroke="#7f878b" strokeDasharray="2 2" strokeWidth={0.8} />
          </g>
        ))}

        {/* ---------- document feeder ---------- */}
        {/* output area under the tray, then the stack when it's in the slot */}
        <polygon points={top(FEED_U1, TRAY_U1, 40, 304, H + 0.5)} fill="#d5dade" />
        {stack('under')}
        {/* document tray: front lip with the dark output gap, surface, paper guides */}
        <polygon points={pts([FEED_U1, 40, H + 2], [TRAY_U1, 40, H + 2], [TRAY_U1, 40, TRAY_Z], [FEED_U1, 40, TRAY_Z])} fill="#2f3538" />
        <polygon points={side(TRAY_U1, 40, 304, H + 2, TRAY_Z)} fill="#41484c" />
        <polygon points={top(FEED_U1, TRAY_U1, 40, 304, TRAY_Z)} fill="#f4f6f7" stroke="#b7bec2" strokeWidth={1} opacity={0.96} />
        <polygon points={top(FEED_U1 + 10, TRAY_U1 - 26, 56, 63, TRAY_Z + 0.6)} fill="#aeb5b9" />
        <polygon points={top(FEED_U1 + 10, TRAY_U1 - 26, 281, 288, TRAY_Z + 0.6)} fill="#aeb5b9" />
        <polygon points={top(TRAY_U1 - 40, TRAY_U1 - 26, 56, 288, TRAY_Z + 0.4)} fill="#e6e9eb" />
        {stack('tray')}
        {/* feeder housing at the left end, with the slot the pages go into */}
        <polygon points={side(FEED_U1, 28, 316, H, HOUSING_Z)} fill="#d6dadd" stroke="#aab1b5" strokeWidth={1} />
        <polygon points={pts([FEED_U1, 58, TRAY_Z + 0.5], [FEED_U1, 288, TRAY_Z + 0.5], [FEED_U1, 288, TRAY_Z + 13], [FEED_U1, 58, TRAY_Z + 13])} fill="#262b2e" />
        <polygon points={front(FEED_U0, FEED_U1, H, HOUSING_Z, 28)} fill="#eef0f2" stroke="#aab1b5" strokeWidth={1} />
        <polygon points={top(FEED_U0, FEED_U1, 28, 316, HOUSING_Z)} fill="#f7f8f9" stroke="#aab1b5" strokeWidth={1} />
        <polygon points={top(FEED_U0 + 14, FEED_U1 - 14, 46, 298, HOUSING_Z + 0.5)} fill="#4b5357" />
        <polygon points={top(FEED_U0 + 22, FEED_U1 - 22, 52, 292, HOUSING_Z + 0.8)} fill="#5c656a" />

        {/* ---------- the stack in the air ---------- */}
        <g ref={shadow} style={{ opacity: 0 }}><rect x={-SL / 2} y={-SW / 2} width={SL} height={SW} rx={8} fill="#000" /></g>
        {stack('above')}
      </svg>
      <ol className="fg-steps">
        <li className={step === 0 ? 'on' : ''}><b>Pull the stack out</b> from under the document tray as it lies. Don't turn it over: the other sides are already facing up.</li>
        <li className={step === 1 ? 'on' : ''}><b>Turn it around</b> so the top edge points left, towards the feeder.</li>
        <li className={step === 2 ? 'on' : ''}><b>Lay all {sheets} sheet{sheets === 1 ? '' : 's'} on the tray</b> and push them left into the feeder until they stop, then press Scan the other sides.</li>
      </ol>
    </div>
  )
}
