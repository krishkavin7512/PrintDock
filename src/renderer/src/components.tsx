import type { ReactNode } from 'react'
import type { Marker, PrinterStatus } from '@shared/types'

export function Toggle({ on, onChange, label, hint, disabled }: { on: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }): React.JSX.Element {
  return (
    <label className="toggle" style={disabled ? { opacity: 0.5, cursor: 'default' } : undefined}>
      <span className="txt"><span>{label}</span>{hint && <small>{hint}</small>}</span>
      <button type="button" role="switch" aria-checked={on} disabled={disabled} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} style={{ border: 0, padding: 0, cursor: 'inherit' }} />
    </label>
  )
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode; disabled?: boolean }[]; onChange: (v: T) => void }): React.JSX.Element {
  return (
    <div className="seg" role="radiogroup">
      {options.map((o) => (
        <button type="button" key={String(o.value)} role="radio" aria-checked={o.value === value} disabled={o.disabled} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

export function Field({ label, children }: { label: ReactNode; children: ReactNode }): React.JSX.Element {
  return <label className="field"><span>{label}</span>{children}</label>
}

export function Modal({ title, children, onClose, wide }: { title: ReactNode; children: ReactNode; onClose: () => void; wide?: boolean }): React.JSX.Element {
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}

export function stateText(s: PrinterStatus | null): { text: string; tone: 'ok' | 'warn' | 'crit' | 'accent' | '' } {
  if (!s) return { text: 'Connecting…', tone: '' }
  if (!s.reachable) return { text: 'Offline', tone: 'crit' }
  const err = s.reasons.find((r) => r.severity === 'error')
  if (err) return { text: 'Needs attention', tone: 'crit' }
  if (s.state === 'printing') return { text: 'Printing', tone: 'accent' }
  if (s.state === 'stopped') return { text: 'Stopped', tone: 'warn' }
  if (s.reasons.some((r) => r.severity === 'warning')) return { text: 'Ready, with a warning', tone: 'warn' }
  return { text: 'Ready', tone: 'ok' }
}

export function StatusPill({ status }: { status: PrinterStatus | null }): React.JSX.Element {
  const { text, tone } = stateText(status)
  return <span className={`pill ${tone} chip`}><span className="dot" />{text}</span>
}

const inkLabel = (m: Marker): string => ({ black: 'Black', cyan: 'Cyan', magenta: 'Magenta', yellow: 'Yellow' } as Record<string, string>)[m.name.toLowerCase()] ?? m.name

export function InkTanks({ markers, height = 132 }: { markers: Marker[]; height?: number }): React.JSX.Element {
  const inks = markers.filter((m) => m.type !== 'waste-ink')
  return (
    <div className="tanks" role="list" aria-label="Ink levels">
      {inks.map((m) => {
        const level = Math.max(0, Math.min(100, m.level))
        const low = m.level >= 0 && m.level <= m.low
        return (
          <div className="tank" role="listitem" key={m.name} aria-label={`${inkLabel(m)} ${m.level < 0 ? 'unknown' : `${m.level}%`}`}>
            <div className="body" style={{ height }}>
              <div className="fill" style={{ height: `${level}%`, background: m.color }} />
              <div className="limit" style={{ bottom: `${m.low}%` }} title="Lower limit line" />
            </div>
            <span className="pct num" style={low ? { color: 'var(--crit)' } : undefined}>{m.level < 0 ? levelText(m.level) : `${m.level}%`}</span>
            <span className="name">{inkLabel(m)}</span>
          </div>
        )
      })}
    </div>
  )
}

/** IPP uses -2 for "unknown" and -3 for "some left, amount unknown". */
export const levelText = (level: number, suffix = ''): string => (level === -3 ? 'OK' : level < 0 ? 'Not reported' : `${level}%${suffix}`)

export function WasteBox({ marker }: { marker: Marker | undefined }): React.JSX.Element | null {
  if (!marker) return null
  const pct = Math.max(0, Math.min(100, marker.level))
  const warnAt = Math.min(marker.high, 80)
  return (
    <div className="waste stack" style={{ gap: 6 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="small">Maintenance cartridge (waste ink)</span>
        <span className="small num">{levelText(marker.level, ' full')}</span>
      </div>
      <div className="bar"><div style={{ width: `${pct}%`, background: pct >= warnAt ? 'var(--warn)' : undefined }} /><span className="mark" style={{ left: `${warnAt}%` }} /></div>
    </div>
  )
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: ReactNode; children?: ReactNode }): React.JSX.Element {
  return <div className="empty">{icon}<h3>{title}</h3>{children && <div className="small" style={{ marginTop: 6 }}>{children}</div>}</div>
}

export function timeAgo(t: number | null | undefined): string {
  if (!t) return ''
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  const d = new Date(t)
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}
