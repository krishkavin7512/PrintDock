import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Table2 } from 'lucide-react'
import type { HistoryEntry, InkSample } from '@shared/types'
import { useApp } from '../state'

/* Chart palette: reference slots 1 (blue) and 2 (orange) for the two print series,
   slot 3 (aqua) for scans; ink trends use each ink's own colour as a single series. */
const VIZ_CSS = `
.viz { --s1: #2a78d6; --s2: #eb6834; --s3: #1baf7a; --ink-black: #2b2f33; --ink-cyan: #00a3c4; --ink-magenta: #d6338a; --ink-yellow: #c99700; --grid: var(--line); --axis: var(--faint); }
@media (prefers-color-scheme: dark) { :root:where(:not([data-theme='light'])) .viz { --s1: #3987e5; --s2: #d95926; --s3: #199e70; --ink-black: #c9d1d5; --ink-cyan: #22b8d6; --ink-magenta: #e0559c; --ink-yellow: #e0b21a; } }
:root[data-theme='dark'] .viz { --s1: #3987e5; --s2: #d95926; --s3: #199e70; --ink-black: #c9d1d5; --ink-cyan: #22b8d6; --ink-magenta: #e0559c; --ink-yellow: #e0b21a; }
.viz { position: relative; }
.viz .tip { position: absolute; pointer-events: none; background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow); border-radius: 8px; padding: 8px 10px; font-size: 12.5px; min-width: 130px; z-index: 5; }
.viz .tip .r { display: flex; align-items: center; gap: 6px; justify-content: space-between; }
.viz .tip i { width: 9px; height: 9px; border-radius: 2px; display: inline-block; }
`

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(600)
  useLayoutEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e.contentRect.width))))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

function niceMax(v: number): { max: number; step: number } {
  if (v <= 0) return { max: 10, step: 5 }
  const raw = v / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  // Pages are whole numbers, so ticks never go below a step of 1.
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && Number.isInteger(s)) ?? 10 * mag)
  return { max: Math.ceil(v / step) * step, step }
}

const MONTHS = 12

interface MonthRow { key: string; label: string; colour: number; bw: number; scans: number }

function monthly(history: HistoryEntry[]): MonthRow[] {
  const now = new Date()
  const rows: MonthRow[] = []
  for (let i = MONTHS - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    rows.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleDateString(undefined, { month: 'short' }), colour: 0, bw: 0, scans: 0 })
  }
  for (const h of history) {
    if (h.status !== 'ok') continue
    const d = new Date(h.at)
    const row = rows.find((r) => r.key === `${d.getFullYear()}-${d.getMonth()}`)
    if (!row) continue
    if (h.kind === 'scan') row.scans += h.pages
    else if (h.kind === 'print') { if (h.color) row.colour += h.pages; else row.bw += h.pages }
  }
  return rows
}

/** Stacked columns (or a single series) with a per-column hover tooltip. */
function Columns({ rows, series, height = 220 }: { rows: MonthRow[]; series: { key: 'colour' | 'bw' | 'scans'; label: string; color: string }[]; height?: number }): React.JSX.Element {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const pad = { l: 40, r: 8, t: 10, b: 24 }
  const plotW = width - pad.l - pad.r, plotH = height - pad.t - pad.b
  const totals = rows.map((r) => series.reduce((s, x) => s + r[x.key], 0))
  const { max, step } = niceMax(Math.max(...totals))
  const band = plotW / rows.length
  const barW = Math.min(24, band * 0.6)
  const y = (v: number): number => pad.t + plotH - (v / max) * plotH
  const ticks: number[] = []
  for (let v = 0; v <= max; v += step) ticks.push(v)

  return (
    <div className="viz" ref={ref} onMouseLeave={() => setHover(null)}>
      <svg className="chart" width={width} height={height} role="img" aria-label={`${series.map((s) => s.label).join(' and ')} per month`}>
        <g className="grid">{ticks.map((t) => <line key={t} x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} strokeWidth={1} />)}</g>
        {ticks.map((t) => <text key={t} x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="num">{t.toLocaleString()}</text>)}
        {rows.map((r, i) => {
          const cx = pad.l + band * i + band / 2
          let base = 0
          const segs = series.map((s, k) => {
            const v = r[s.key]
            if (!v) return null
            const y0 = y(base), y1 = y(base + v)
            base += v
            const isTop = series.slice(k + 1).every((n) => !r[n.key])
            const h = Math.max(1, y0 - y1 - (k > 0 ? 2 : 0)) // 2px surface gap between stacked segments
            const top = y0 - (k > 0 ? 2 : 0) - h
            const x = cx - barW / 2
            const rr = isTop ? Math.min(4, h, barW / 2) : 0
            const d = `M${x},${top + h} L${x},${top + rr} Q${x},${top} ${x + rr},${top} L${x + barW - rr},${top} Q${x + barW},${top} ${x + barW},${top + rr} L${x + barW},${top + h} Z`
            return <path key={s.key} d={d} fill={s.color} />
          })
          return (
            <g key={r.key}>
              {segs}
              <text x={cx} y={height - 6} textAnchor="middle">{r.label}</text>
              <rect x={pad.l + band * i} y={pad.t} width={band} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          )
        })}
        <line x1={pad.l} x2={width - pad.r} y1={y(0)} y2={y(0)} stroke="var(--axis)" strokeWidth={1} />
        {hover !== null && <rect x={pad.l + band * hover} y={pad.t} width={band} height={plotH} fill="var(--ink)" opacity={0.04} pointerEvents="none" />}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: Math.min(width - 150, pad.l + band * hover + band / 2 + 12), top: 8 }}>
          <b>{rows[hover].label}</b>
          {series.map((s) => <div className="r" key={s.key}><span className="row" style={{ gap: 6 }}><i style={{ background: s.color }} />{s.label}</span><span className="num">{rows[hover][s.key]}</span></div>)}
          {series.length > 1 && <div className="r" style={{ borderTop: '1px solid var(--line)', marginTop: 4, paddingTop: 4 }}><span>Total</span><span className="num">{totals[hover]}</span></div>}
        </div>
      )}
    </div>
  )
}

/** One ink's level over time: a single 2px line with a wash, end dot and end label. */
function InkTrend({ name, color, points }: { name: string; color: string; points: { at: number; v: number }[] }): React.JSX.Element {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const height = 120
  const pad = { l: 30, r: 46, t: 10, b: 20 }
  const plotW = width - pad.l - pad.r, plotH = height - pad.t - pad.b
  const t0 = points[0]?.at ?? Date.now(), t1 = Math.max(t0 + 1, points[points.length - 1]?.at ?? Date.now())
  const x = (t: number): number => pad.l + ((t - t0) / (t1 - t0)) * plotW
  const y = (v: number): number => pad.t + plotH - (Math.max(0, Math.min(100, v)) / 100) * plotH
  // Step line: ink levels change in jumps, not smoothly.
  let d = ''
  points.forEach((p, i) => { d += i === 0 ? `M${x(p.at)},${y(p.v)}` : `H${x(p.at)}V${y(p.v)}` })
  if (points.length) d += `H${x(t1)}`
  const area = points.length ? `${d}V${y(0)}H${x(t0)}Z` : ''
  const last = points[points.length - 1]
  const onMove = (e: React.MouseEvent): void => {
    const bx = e.currentTarget.getBoundingClientRect().left
    const t = t0 + ((e.clientX - bx - pad.l) / plotW) * (t1 - t0)
    let idx = 0
    points.forEach((p, i) => { if (p.at <= t) idx = i })
    setHover(idx)
  }
  return (
    <div className="viz" ref={ref}>
      <div className="row" style={{ justifyContent: 'space-between' }}><h3>{name}</h3><span className="small muted num">{last ? `${last.v}% now` : 'no data yet'}</span></div>
      <svg className="chart" width={width} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label={`${name} ink level over time`}>
        <g className="grid">{[0, 50, 100].map((v) => <line key={v} x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} strokeWidth={1} />)}</g>
        {[0, 50, 100].map((v) => <text key={v} x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="num">{v}</text>)}
        {area && <path d={area} fill={color} opacity={0.1} />}
        {d && <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
        {last && <>
          <circle cx={x(t1)} cy={y(last.v)} r={6} fill="var(--surface)" />
          <circle cx={x(t1)} cy={y(last.v)} r={4} fill={color} />
          <text x={x(t1) + 9} y={y(last.v) + 4} style={{ fill: 'var(--ink)' }} className="num">{last.v}%</text>
        </>}
        <text x={pad.l} y={height - 4}>{new Date(t0).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</text>
        <text x={width - pad.r} y={height - 4} textAnchor="end">Today</text>
        {hover !== null && points[hover] && <line x1={x(points[hover].at)} x2={x(points[hover].at)} y1={pad.t} y2={pad.t + plotH} stroke="var(--faint)" strokeWidth={1} />}
      </svg>
      {hover !== null && points[hover] && (
        <div className="tip" style={{ left: Math.min(width - 150, x(points[hover].at) + 10), top: 26 }}>
          <b>{new Date(points[hover].at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</b>
          <div className="r"><span className="row" style={{ gap: 6 }}><i style={{ background: color }} />{name}</span><span className="num">{points[hover].v}%</span></div>
        </div>
      )}
    </div>
  )
}

const INK_VARS: Record<string, string> = { black: 'var(--ink-black)', cyan: 'var(--ink-cyan)', magenta: 'var(--ink-magenta)', yellow: 'var(--ink-yellow)' }

export function Stats(): React.JSX.Element {
  const { status } = useApp()
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [ink, setInk] = useState<InkSample[]>([])
  const [table, setTable] = useState(false)

  useEffect(() => {
    void window.printdock.history().then(setHistory)
    void window.printdock.inkSamples().then(setInk)
  }, [])

  const rows = useMemo(() => monthly(history), [history])
  const thisMonth = rows[rows.length - 1]
  const prints = history.filter((h) => h.kind === 'print' && h.status === 'ok')
  const allPrinted = prints.reduce((s, h) => s + h.pages, 0)
  const colourShare = allPrinted ? Math.round((prints.filter((h) => h.color).reduce((s, h) => s + h.pages, 0) / allPrinted) * 100) : 0
  const inkNames = (status?.markers ?? []).filter((m) => m.type !== 'waste-ink').map((m) => m.name)
  const names = inkNames.length ? inkNames : ['Black', 'Cyan', 'Magenta', 'Yellow']

  return (
    <div className="page">
      <style>{VIZ_CSS}</style>
      <div className="page-head">
        <div><h1>Usage & ink</h1><p>Pages printed and scanned from this PC by {window.printdock.user}, and how the ink has gone down.</p></div>
        <button className="btn" onClick={() => setTable((t) => !t)}><Table2 size={15} />{table ? 'Show charts' : 'Show as table'}</button>
      </div>

      <div className="grid cols-3">
        <div className="card stat"><span className="label">Printed this month</span><b>{(thisMonth.colour + thisMonth.bw).toLocaleString()}</b><span className="small muted">pages</span></div>
        <div className="card stat"><span className="label">Scanned this month</span><b>{thisMonth.scans.toLocaleString()}</b><span className="small muted">pages</span></div>
        <div className="card stat"><span className="label">Printed in colour</span><b>{colourShare}%</b><span className="small muted">of {allPrinted.toLocaleString()} pages so far</span></div>
      </div>

      {table ? (
        <section className="card">
          <table className="list">
            <thead><tr><th>Month</th><th>Colour prints</th><th>B&W prints</th><th>Scans</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.key}><td>{r.label}</td><td className="num">{r.colour}</td><td className="num">{r.bw}</td><td className="num">{r.scans}</td></tr>)}</tbody>
          </table>
        </section>
      ) : (
        <div className="grid cols-2" style={{ alignItems: 'start' }}>
          <section className="card viz">
            <div className="card-head"><h2>Pages printed per month</h2><div className="legend"><span><i style={{ background: 'var(--s1)' }} />Colour</span><span><i style={{ background: 'var(--s2)' }} />Black & white</span></div></div>
            <Columns rows={rows} series={[{ key: 'colour', label: 'Colour', color: 'var(--s1)' }, { key: 'bw', label: 'Black & white', color: 'var(--s2)' }]} />
          </section>
          <section className="card">
            <div className="card-head"><h2>Pages scanned per month</h2></div>
            <Columns rows={rows} series={[{ key: 'scans', label: 'Scanned pages', color: 'var(--s3)' }]} />
          </section>
        </div>
      )}

      <section className="card">
        <div className="card-head"><h2>Ink levels over time</h2><span className="small muted">As reported by the printer; refills show as jumps back up</span></div>
        <div className="grid cols-2">
          {names.map((n) => (
            <InkTrend key={n} name={n} color={INK_VARS[n.toLowerCase()] ?? 'var(--s1)'} points={ink.filter((s) => s.levels[n] !== undefined && s.levels[n] >= 0).map((s) => ({ at: s.at, v: s.levels[n] }))} />
          ))}
        </div>
      </section>
      <p className="small faint" style={{ margin: 0 }}>Family-wide totals across every PC arrive with the home-server version of PrintDock.</p>
    </div>
  )
}
