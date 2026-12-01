import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react'

export interface ViewerItem {
  key: string
  label: string
  /** Returns an image URL (object URL or data URL) at full size. */
  load: () => Promise<string>
}

/**
 * Full-screen page viewer: arrow keys or the side buttons move between pages,
 * the mouse wheel zooms where you point, drag to move around, Esc closes.
 */
export function Viewer({ items, start, onClose }: { items: ViewerItem[]; start: number; onClose: () => void }): React.JSX.Element {
  const [index, setIndex] = useState(Math.min(Math.max(0, start), items.length - 1))
  const [url, setUrl] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null)
  const item = items[index]

  // The parent passes a new onClose on every render; keep the latest without re-running the setup.
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const close = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    onCloseRef.current()
  }, [])

  // Real full screen, entered once; leaving it (Esc, F11) closes the viewer too.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const onChange = (): void => { if (!document.fullscreenElement) onCloseRef.current() }
    void el.requestFullscreen().then(() => document.addEventListener('fullscreenchange', onChange)).catch(() => undefined)
    el.focus()
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    let live = true
    let made: string | null = null
    setUrl(null)
    setZoom(1)
    setPan({ x: 0, y: 0 })
    void item.load().then((u) => {
      if (u.startsWith('blob:')) made = u
      if (live) setUrl(u)
      else if (made) URL.revokeObjectURL(made)
    })
    return () => { live = false; if (made) URL.revokeObjectURL(made) }
  }, [item.key]) // eslint-disable-line react-hooks/exhaustive-deps -- reload only when the page changes

  const go = (d: number): void => setIndex((i) => Math.min(items.length - 1, Math.max(0, i + d)))
  const zoomBy = (f: number, at = { x: 0, y: 0 }): void => {
    setZoom((z) => {
      const nz = Math.min(8, Math.max(1, z * f))
      setPan((p) => (nz === 1 ? { x: 0, y: 0 } : { x: at.x - (at.x - p.x) * (nz / z), y: at.y - (at.y - p.y) * (nz / z) }))
      return nz
    })
  }

  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowRight' || e.key === 'PageDown') go(1)
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1)
    else if (e.key === '+' || e.key === '=') zoomBy(1.25)
    else if (e.key === '-') zoomBy(0.8)
    else if (e.key === '0') { setZoom(1); setPan({ x: 0, y: 0 }) }
    else if (e.key === 'Escape') close()
    else return
    e.preventDefault()
  }

  const centre = (e: React.MouseEvent | React.WheelEvent): { x: number; y: number } => {
    const r = root.current!.getBoundingClientRect()
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }
  }

  return (
    <div ref={root} className="viewer" tabIndex={-1} onKeyDown={onKey} role="dialog" aria-label={`Page viewer: ${item.label}`}
      onWheel={(e) => zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, centre(e))}>
      <div className="viewer-stage"
        onPointerDown={(e) => { if (zoom > 1) { drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }; (e.target as HTMLElement).setPointerCapture(e.pointerId) } }}
        onPointerMove={(e) => { const d = drag.current; if (d) setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }) }}
        onPointerUp={() => { drag.current = null }}
        onDoubleClick={(e) => { if (zoom > 1) { setZoom(1); setPan({ x: 0, y: 0 }) } else zoomBy(2.5, centre(e)) }}
        style={{ cursor: zoom > 1 ? 'grab' : 'zoom-in' }}>
        {url ? <img src={url} alt={item.label} draggable={false} style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }} /> : <Loader2 size={32} className="spin" />}
      </div>
      {index > 0 && <button className="viewer-nav left" onClick={() => go(-1)} aria-label="Previous page"><ChevronLeft size={34} /></button>}
      {index < items.length - 1 && <button className="viewer-nav right" onClick={() => go(1)} aria-label="Next page"><ChevronRight size={34} /></button>}
      <div className="viewer-bar">
        <span className="num">{item.label} of {items.length}</span>
        <span className="spacer" />
        <button onClick={() => zoomBy(0.8)} title="Zoom out (−)"><ZoomOut size={18} /></button>
        <span className="num" style={{ minWidth: 48, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
        <button onClick={() => zoomBy(1.25)} title="Zoom in (+)"><ZoomIn size={18} /></button>
        <button onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }) }} title="Fit to screen (0)"><Maximize2 size={18} /></button>
        <button onClick={close} title="Close (Esc)"><X size={20} /></button>
      </div>
    </div>
  )
}
