import { useEffect, useRef, useState } from 'react'

/* ======================================================================
 * Scan, other sides: how to put the stack back, drawn on the PIXMA G4780.
 *
 * The G4780's document tray lies flat on top of the scanner lid with the
 * feeder at its right end. Pages feed sideways, top edge first, and come out
 * face down in the slot under the tray with their top edge pointing left.
 * So for the other sides: pull the stack out as it lies (the other sides are
 * already facing up), turn it around so the top edge points right, and lay
 * it on the tray pushed into the feeder.
 *
 * Drawn from a small 3-D model in millimetres (Canon's 416 x 363 x 212 mm
 * body) with an oblique projection; the stack moves by recomputing its
 * affine transform every frame.
 * ==================================================================== */

const W = 416, D = 363, H = 212
const A = 0.62, B = 0.3, C = 0.22, E = 0.62, OX = 30, OY = 300
type V3 = [number, number, number]
const P = (u: number, v: number, z: number): [number, number] => [OX + u * A + v * B, OY - v * C - z * E]
const pts = (...ps: V3[]): string => ps.map((p) => P(...p).map((n) => n.toFixed(1)).join(',')).join(' ')
const quad = (u0: number, u1: number, v0: number, v1: number, z: number): string => pts([u0, v0, z], [u1, v0, z], [u1, v1, z], [u0, v1, z])
const front = (u0: number, u1: number, z0: number, z1: number, v = 0): string => pts([u0, v, z0], [u1, v, z0], [u1, v, z1], [u0, v, z1])

// A4 lying sideways: local x = length (top edge at +x), local y = width.
const SL = 297, SW = 210
const TRAY_Z = H + 14 // document tray surface
const FEED_U = 305 // where the feeder housing starts

interface Pose { u: number; v: number; z: number; turn: number }
const IN_SLOT: Pose = { u: 158, v: 108, z: H + 3, turn: Math.PI } // front edge sticks out from under the tray
const PULLED: Pose = { u: 158, v: 0, z: H + 3, turn: Math.PI }
const LIFTED: Pose = { u: 158, v: -6, z: H + 96, turn: Math.PI }
const TURNED: Pose = { u: 158, v: 20, z: H + 104, turn: 0 }
const ON_TRAY: Pose = { u: 152, v: 172, z: TRAY_Z + 1, turn: 0 }
const PUSHED: Pose = { u: 178, v: 172, z: TRAY_Z + 1, turn: 0 }

const LOOP_MS = 9000
const KEYS: { t: number; pose: Pose; step: number }[] = [
  { t: 0, pose: IN_SLOT, step: 0 },
  { t: 0.08, pose: IN_SLOT, step: 0 },
  { t: 0.22, pose: PULLED, step: 0 },
  { t: 0.34, pose: LIFTED, step: 0 },
  { t: 0.54, pose: TURNED, step: 1 },
  { t: 0.7, pose: ON_TRAY, step: 2 },
  { t: 0.8, pose: PUSHED, step: 2 },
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

/** Places a flat sheet (local x = length, y = width, y pointing towards you) at a pose. */
function sheetMatrix(p: Pose, lift: number): string {
  const c = Math.cos(p.turn), s = Math.sin(p.turn)
  const ex = [A * c + B * s, -C * s]
  const ey = [A * s - B * c, C * c]
  const [x, y] = P(p.u, p.v, p.z + lift)
  return `matrix(${ex[0].toFixed(4)} ${ex[1].toFixed(4)} ${ey[0].toFixed(4)} ${ey[1].toFixed(4)} ${x.toFixed(2)} ${y.toFixed(2)})`
}

function Sheet({ label }: { label: boolean }): React.JSX.Element {
  return (
    <g>
      <rect x={-SL / 2} y={-SW / 2} width={SL} height={SW} rx={3} fill="#ffffff" stroke="#9aa3a8" strokeWidth={2.4} />
      {label && (
        <>
          {/* Text lines run across the page; the top of the page is at +x. */}
          {Array.from({ length: 10 }, (_, i) => (
            <rect key={i} x={SL / 2 - 70 - i * 20} y={-SW / 2 + 22} width={7} height={i % 4 === 3 ? 90 : 166} rx={3} fill="#c9d0d4" />
          ))}
          <path d={`M ${SL / 2 - 8} 0 l -24 -17 v 10 h -26 v 14 h 26 v 10 z`} fill="var(--accent)" />
          <text x={-30} y={-(SL / 2 - 58)} transform="rotate(90)" fontSize={21} fontWeight={700} fill="var(--accent)">TOP</text>
        </>
      )}
    </g>
  )
}

export function FeederTurnAnimation({ sheets }: { sheets: number }): React.JSX.Element {
  const low = useRef<(SVGGElement | null)[]>([])
  const high = useRef<(SVGGElement | null)[]>([])
  const [step, setStep] = useState(0)

  useEffect(() => {
    const place = (pose: Pose): void => {
      // Under the tray the stack is drawn below it; once lifted, above everything.
      const above = pose.z > TRAY_Z
      low.current.forEach((g, i) => { if (g) { g.setAttribute('transform', sheetMatrix(pose, i * 2.4)); g.style.display = above ? 'none' : '' } })
      high.current.forEach((g, i) => { if (g) { g.setAttribute('transform', sheetMatrix(pose, i * 2.4)); g.style.display = above ? '' : 'none' } })
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { place(PUSHED); setStep(2); return }
    let raf = 0, last = -1
    const start = performance.now()
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame)
      const svg = high.current[0]?.ownerSVGElement
      if (!svg || svg.getBoundingClientRect().width === 0) return // tab hidden
      const { pose, step: s } = poseAt(((now - start) % LOOP_MS) / LOOP_MS)
      place(pose)
      if (s !== last) { last = s; setStep(s) }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  const stack = (refs: React.MutableRefObject<(SVGGElement | null)[]>): React.JSX.Element[] =>
    [0, 1, 2].map((i) => (
      <g key={i} ref={(el) => { refs.current[i] = el }} transform={sheetMatrix(IN_SLOT, i * 2.4)}>
        <Sheet label={i === 2} />
      </g>
    ))

  return (
    <div className="fg-wrap">
      <svg className="fg-art" viewBox="0 0 400 330" role="img" aria-label="Pull the stack out from under the document tray, turn it around so the top edge points right, and push it into the feeder">
        <defs>
          <linearGradient id="fg-screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5aa0e6" /><stop offset="1" stopColor="#1d4f8a" /></linearGradient>
          <radialGradient id="fg-shadow"><stop offset="0" stopColor="#000" stopOpacity="0.3" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
        </defs>
        <ellipse cx={P(W / 2, D / 2, 0)[0] + 6} cy={P(W / 2, D / 2, 0)[1] + 10} rx={200} ry={44} fill="url(#fg-shadow)" />

        {/* Body: right side, front, top */}
        <polygon points={pts([W, 0, 0], [W, D, 0], [W, D, H], [W, 0, H])} fill="#cfd4d7" stroke="#b3babe" strokeWidth={1} />
        <polygon points={front(0, W, 0, H)} fill="#f4f5f6" stroke="#bcc3c7" strokeWidth={1} />
        <polygon points={quad(0, W, 0, D, H)} fill="#e7eaec" stroke="#bcc3c7" strokeWidth={1} />
        <polyline points={pts([0, 0, H - 30], [W, 0, H - 30], [W, D, H - 30])} fill="none" stroke="#c8ced2" strokeWidth={1.2} />

        {/* Front: black tank (left), control panel with touchscreen, paper output, colour tanks (right) */}
        <polygon points={front(14, 34, 28, 100, -1)} fill="#fff" stroke="#b9c0c4" strokeWidth={0.8} />
        <polygon points={front(17, 31, 30, 78, -1.5)} fill="#2a2a2a" />
        <polygon points={front(118, 286, 96, 170, -1)} fill="#eceff1" stroke="#c3c9cd" strokeWidth={1} />
        <polygon points={front(168, 226, 104, 162, -1.5)} fill="url(#fg-screen)" />
        {[[136, 150], [136, 126], [256, 150], [256, 126], [272, 112]].map(([u, z], i) => (
          <circle key={i} cx={P(u, -1.5, z)[0]} cy={P(u, -1.5, z)[1]} r={3.6} fill={i === 4 ? '#8fc49a' : '#c3c9cd'} />
        ))}
        <polygon points={front(104, 300, 40, 72, -0.5)} fill="#3d4448" />
        <polygon points={pts([114, -66, 38], [292, -66, 38], [300, 0, 42], [104, 0, 42])} fill="#e1e5e8" stroke="#b9c0c4" strokeWidth={1} />
        {[['#1ea7d8', 330], ['#d6378e', 352], ['#f3c53a', 374]].map(([color, u]) => (
          <g key={color as string}>
            <polygon points={front(u as number, (u as number) + 13, 24, 92, -1)} fill="#fff" stroke="#b9c0c4" strokeWidth={0.8} />
            <polygon points={front((u as number) + 2, (u as number) + 11, 26, 70, -1.5)} fill={color as string} />
          </g>
        ))}

        {/* Output slot under the document tray, where the scanned stack lies */}
        <polygon points={quad(18, FEED_U, 42, 302, H + 0.5)} fill="#d3d8db" />
        {stack(low)}

        {/* Document tray (flat, on the lid) with its front edge and paper guides */}
        <polygon points={pts([18, 42, H + 3], [FEED_U, 42, H + 3], [FEED_U, 42, TRAY_Z], [18, 42, TRAY_Z])} fill="#3d4448" />
        <polygon points={quad(18, FEED_U, 42, 302, TRAY_Z)} fill="#f2f4f5" stroke="#bcc3c7" strokeWidth={1} opacity={0.94} />
        <polygon points={quad(34, FEED_U - 10, 58, 64, TRAY_Z + 0.5)} fill="#b7bec2" />
        <polygon points={quad(34, FEED_U - 10, 280, 286, TRAY_Z + 0.5)} fill="#b7bec2" />

        {/* Feeder housing at the right end of the tray, with the slot pages go into */}
        <polygon points={pts([FEED_U, 30, H], [FEED_U, 314, H], [FEED_U, 314, H + 42], [FEED_U, 30, H + 42])} fill="#dfe3e6" stroke="#b3babe" strokeWidth={1} />
        <polygon points={pts([FEED_U, 60, TRAY_Z + 1], [FEED_U, 284, TRAY_Z + 1], [FEED_U, 284, TRAY_Z + 12], [FEED_U, 60, TRAY_Z + 12])} fill="#2f3539" />
        <polygon points={pts([FEED_U, 30, H], [W - 14, 30, H], [W - 14, 30, H + 42], [FEED_U, 30, H + 42])} fill="#eef0f2" stroke="#b3babe" strokeWidth={1} />
        <polygon points={quad(FEED_U, W - 14, 30, 314, H + 42)} fill="#f6f7f8" stroke="#b3babe" strokeWidth={1} />
        <polygon points={quad(FEED_U + 18, W - 30, 60, 284, H + 42.5)} fill="#454c50" opacity={0.85} />

        {stack(high)}
      </svg>
      <ol className="fg-steps">
        <li className={step === 0 ? 'on' : ''}><b>Pull the stack out</b> from under the document tray as it lies. Don't turn it over: the other sides are already facing up.</li>
        <li className={step === 1 ? 'on' : ''}><b>Turn it around</b> so the top edge points right, towards the feeder.</li>
        <li className={step === 2 ? 'on' : ''}><b>Lay all {sheets} sheet{sheets === 1 ? '' : 's'} on the tray</b> and push them into the feeder until they stop, then press Scan the other sides.</li>
      </ol>
    </div>
  )
}
