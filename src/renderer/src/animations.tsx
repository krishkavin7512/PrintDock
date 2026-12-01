import { useEffect, useRef } from 'react'
import type { Sides } from '@shared/types'

/* ======================================================================
 * Double-sided picker: three cards, each with a small sheet that shows
 * what the option means. The chosen one keeps playing; the others play
 * while the mouse is over them.
 * ==================================================================== */

const SIDES: { value: Sides; label: string; hint: string }[] = [
  { value: 'one-sided', label: 'One side', hint: 'Back stays blank' },
  { value: 'two-sided-long-edge', label: 'Both, book', hint: 'Turn pages sideways' },
  { value: 'two-sided-short-edge', label: 'Both, flip up', hint: 'Turn pages upwards' }
]

export function SidesPicker({ value, onChange }: { value: Sides; onChange: (v: Sides) => void }): React.JSX.Element {
  return (
    <div className="sides-picker" role="radiogroup" aria-label="Sides">
      {SIDES.map((s) => (
        <button key={s.value} type="button" role="radio" aria-checked={s.value === value} className={`sides-card ${s.value === value ? 'on' : ''}`} onClick={() => onChange(s.value)}>
          <span className={`sides-stage k-${s.value}`} aria-hidden="true">
            <span className="hinge" />
            <span className="sheet">
              <span className="face front"><b>1</b><i /><i /><i /></span>
              <span className={`face back ${s.value === 'one-sided' ? 'blank' : ''}`}>{s.value === 'one-sided' ? null : <><b>2</b><i /><i /><i /></>}</span>
            </span>
          </span>
          <span className="sides-label">{s.label}</span>
          <span className="sides-hint">{s.hint}</span>
        </button>
      ))}
    </div>
  )
}

/* ======================================================================
 * "How it comes out": the first sheets of the real document, turning the
 * way they will once printed, on a loop.
 * ==================================================================== */

interface PreviewProps {
  /** Thumbnail per printed face, in printing order; null = blank side. */
  faces: (string | null)[]
  sides: Sides
}

const TURN_MS = 1300
const GAP_MS = 450
const HOLD_MS = 1400
const RESET_MS = 700

export function DuplexPreview({ faces, sides }: PreviewProps): React.JSX.Element {
  const duplex = sides !== 'one-sided'
  const flipUp = sides === 'two-sided-short-edge'
  // Up to three sheets: front and back of each.
  const sheets: { front: string | null; back: string | null }[] = []
  for (let i = 0; sheets.length < 3; ) {
    if (duplex) {
      if (i >= faces.length) break
      sheets.push({ front: faces[i] ?? null, back: faces[i + 1] ?? null })
      i += 2
    } else {
      if (i >= faces.length) break
      sheets.push({ front: faces[i] ?? null, back: null })
      i += 1
    }
  }
  const stage = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = stage.current
    if (!el) return
    const nodes = [...el.querySelectorAll<HTMLElement>('.dp-sheet')]
    const n = nodes.length
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const turnAll = n * (TURN_MS + GAP_MS)
    const cycle = turnAll + HOLD_MS + RESET_MS + HOLD_MS / 2
    const ease = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
    const place = (node: HTMLElement, i: number, p: number): void => {
      const angle = 180 * p
      // Sheets lie a hair apart so they never cut through each other.
      const z = (n - i) * 0.6
      node.style.transform = flipUp ? `rotateX(${angle}deg) translateZ(${z}px)` : `rotateY(${-angle}deg) translateZ(${z}px)`
    }
    if (reduce) { nodes.forEach((node, i) => place(node, i, i === 0 && n > 0 ? 1 : 0)); return }
    let raf = 0
    const start = performance.now()
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame)
      if (el.offsetParent === null) return // tab hidden: skip the work
      const t = (now - start) % cycle
      nodes.forEach((node, i) => {
        let p: number
        const from = i * (TURN_MS + GAP_MS) + GAP_MS
        if (t < turnAll + HOLD_MS) p = Math.min(1, Math.max(0, (t - from) / TURN_MS))
        else p = 1 - Math.min(1, (t - turnAll - HOLD_MS) / RESET_MS)
        place(node, i, ease(p))
      })
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [n(sheets), flipUp])

  const face = (src: string | null, cls: string, blankText: string): React.JSX.Element => (
    <div className={`dp-face ${cls} ${src ? '' : 'blank'}`}>{src ? <img src={src} alt="" draggable={false} /> : <span>{blankText}</span>}</div>
  )

  return (
    <div className={`dp-wrap ${flipUp ? 'flip-up' : 'book'}`}>
      <div className="dp-stage" ref={stage}>
        <div className="dp-hinge" />
        {sheets.map((s, i) => (
          <div key={i} className="dp-sheet" style={{ zIndex: sheets.length - i }}>
            {face(s.front, 'front', 'Blank')}
            {face(s.back, 'back', duplex ? 'Blank back' : 'Blank: one side only')}
          </div>
        ))}
      </div>
      <p className="small muted dp-caption">
        {sides === 'one-sided' && 'Each page on its own sheet; the backs stay blank.'}
        {sides === 'two-sided-long-edge' && 'Pages turn sideways like a book. Good for portrait documents.'}
        {sides === 'two-sided-short-edge' && 'Pages flip upwards like a notepad. Good for landscape slides and calendars.'}
      </p>
    </div>
  )
}

const n = (xs: unknown[]): number => xs.length

/* ======================================================================
 * Scan flip step: how to put the stack back for the back sides.
 * The feeder drops pages face down with their top edge towards you, so
 * the stack is lifted out as it lies, turned round end to end (not turned
 * over) and put back with the top edge going in first.
 * ==================================================================== */

export function FeederTurnAnimation({ sheets }: { sheets: number }): React.JSX.Element {
  return (
    <div className="ft-wrap">
      <div className="ft-view" aria-hidden="true">
        <div className="ft-scene">
          <div className="ft-printer"><span>Printer</span></div>
          <div className="ft-feeder"><span>Feeder</span></div>
          <div className="ft-output"><span>Output slot</span></div>
          <div className="ft-stack">
            <div className="ft-sheet s3" />
            <div className="ft-sheet s2" />
            <div className="ft-sheet s1">
              <span className="ft-back">Other sides up</span>
              <span className="ft-top">▼ Top edge</span>
            </div>
          </div>
        </div>
      </div>
      <ol className="ft-steps">
        <li className="st1"><b>Lift the stack out as it lies.</b> Don't turn it over: the other sides are already facing up.</li>
        <li className="st2"><b>Turn it around</b> so the top edge points into the feeder.</li>
        <li className="st3"><b>Put all {sheets} sheet{sheets === 1 ? '' : 's'} back in the feeder</b>, then press Scan the other sides. Pages come out upright and in order either way.</li>
      </ol>
    </div>
  )
}
