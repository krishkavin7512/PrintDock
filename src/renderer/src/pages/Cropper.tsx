import { useRef, useState } from 'react'

export interface Rect { x: number; y: number; w: number; h: number }

/** Drag a rectangle over an image. Values are fractions (0..1) of the image size. */
export function Cropper({ src, value, onChange }: { src: string; value: Rect; onChange: (r: Rect) => void }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<null | { mode: string; sx: number; sy: number; start: Rect }>(null)

  const frac = (e: React.PointerEvent): [number, number] => {
    const b = ref.current!.getBoundingClientRect()
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]
  }
  const clamp = (r: Rect): Rect => {
    const w = Math.max(0.03, Math.min(1, r.w)), h = Math.max(0.03, Math.min(1, r.h))
    return { w, h, x: Math.max(0, Math.min(1 - w, r.x)), y: Math.max(0, Math.min(1 - h, r.y)) }
  }
  const down = (mode: string) => (e: React.PointerEvent): void => {
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture(e.pointerId)
    const [sx, sy] = frac(e)
    setDrag({ mode, sx, sy, start: value })
  }
  const move = (e: React.PointerEvent): void => {
    if (!drag) return
    const [x, y] = frac(e)
    const dx = x - drag.sx, dy = y - drag.sy, s = drag.start
    if (drag.mode === 'move') onChange(clamp({ ...s, x: s.x + dx, y: s.y + dy }))
    else if (drag.mode === 'new') onChange(clamp({ x: Math.min(drag.sx, x), y: Math.min(drag.sy, y), w: Math.abs(dx), h: Math.abs(dy) }))
    else {
      let { x: nx, y: ny, w, h } = s
      if (drag.mode.includes('w')) { nx = s.x + dx; w = s.w - dx }
      if (drag.mode.includes('e')) w = s.w + dx
      if (drag.mode.includes('n')) { ny = s.y + dy; h = s.h - dy }
      if (drag.mode.includes('s')) h = s.h + dy
      onChange(clamp({ x: nx, y: ny, w, h }))
    }
  }
  const pct = (n: number): string => `${n * 100}%`
  return (
    <div className="cropper" ref={ref} onPointerDown={down('new')} onPointerMove={move} onPointerUp={() => setDrag(null)}>
      <img src={src} alt="Preview" draggable={false} />
      <div className="box" style={{ left: pct(value.x), top: pct(value.y), width: pct(value.w), height: pct(value.h) }} onPointerDown={down('move')}>
        {['nw', 'ne', 'sw', 'se'].map((c) => (
          <span key={c} className="h" onPointerDown={down(c)} style={{
            [c.includes('n') ? 'top' : 'bottom']: -8, [c.includes('w') ? 'left' : 'right']: -8,
            cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize'
          }} />
        ))}
      </div>
    </div>
  )
}
