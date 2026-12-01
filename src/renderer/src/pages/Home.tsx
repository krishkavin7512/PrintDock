import { useEffect, useState } from 'react'
import { AlertTriangle, BellRing, CheckCircle2, FileText, Printer, ScanLine, Wifi } from 'lucide-react'
import { mediaLabel } from '@shared/media'
import type { HistoryEntry } from '@shared/types'
import type { WebInfo } from '../../../preload/api'
import { useAction, useApp } from '../state'
import { InkTanks, stateText, timeAgo, WasteBox } from '../components'

export function Home(): React.JSX.Element {
  const { status, go, settings } = useApp()
  const [web, setWeb] = useState<WebInfo | null>(null)
  const [recent, setRecent] = useState<HistoryEntry[]>([])
  const [busy, run] = useAction()

  useEffect(() => {
    const load = (): void => {
      void window.printdock.webInfo().then(setWeb)
      void window.printdock.history().then((h) => setRecent(h.slice(0, 6)))
    }
    load()
    const t = setInterval(load, 30000)
    const off = window.printdock.on('history', load)
    return () => { clearInterval(t); off() }
  }, [])

  const st = stateText(status)
  const waste = status?.markers.find((m) => m.type === 'waste-ink')
  const reachable = !!status?.reachable
  const profile = settings?.profiles.find((p) => p.id === settings.defaultProfile) ?? settings?.profiles[0]

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Good {greeting()}, {firstName(window.printdock.user)}</h1>
          <p>Your Canon PIXMA G4780 at {status?.host ?? '…'}</p>
        </div>
        <button className="btn" disabled={!reachable || busy} onClick={() => run(() => window.printdock.identify(), 'The printer should beep now')}>
          <BellRing size={16} />Find my printer
        </button>
      </div>

      {status?.reasons.filter((r) => r.severity !== 'report').map((r) => (
        <div key={r.keyword} className={`notice ${r.severity === 'error' ? 'crit' : 'warn'}`}><AlertTriangle size={18} /><div>{r.message}</div></div>
      ))}
      {!reachable && status && (
        <div className="notice crit"><AlertTriangle size={18} /><div><b>PrintDock can't reach the printer.</b> Check it's switched on and on Wi-Fi. {status.error && <span className="muted">({status.error})</span>}</div></div>
      )}

      <section className="card hero">
        <div className="stack" style={{ gap: 16 }}>
          <div className="state">
            <span className={`pill ${st.tone}`}><span className="dot" />{status?.state === 'printing' ? 'Busy' : reachable ? 'Online' : 'Offline'}</span>
            {status?.queuedJobs ? <span className="pill accent">{status.queuedJobs} in queue</span> : null}
          </div>
          <div className="big-state">{st.text}</div>
          <dl className="kv">
            <dt>Paper size set</dt><dd>{status?.mediaReady.length ? status.mediaReady.map(mediaLabel).join(', ') : '–'}</dd>
            <dt>Document feeder</dt><dd>{status?.scanner ? (status.scanner.adfLoaded ? <span className="pill accent">Pages loaded, ready to scan</span> : 'Empty') : '–'}</dd>
            <dt>Wi-Fi</dt><dd>{web?.signal != null ? <span className="row" style={{ gap: 6 }}><Wifi size={15} />Signal {web.signal}% · link quality {web.linkQuality}%</span> : '–'}</dd>
            <dt>Speed</dt><dd className="num">{status?.pagesPerMinute ? `${status.pagesPerMinute} pages/min black, ${status.pagesPerMinuteColor} colour` : '–'}</dd>
          </dl>
          <WasteBox marker={waste} />
        </div>
        <div className="stack" style={{ alignItems: 'center' }}>
          <span className="label">Ink tanks</span>
          <InkTanks markers={status?.markers ?? []} />
          <span className="faint small" style={{ maxWidth: 260, textAlign: 'center' }}>Estimated by the printer. The dashed line is the lower limit; check the tanks themselves before refilling.</span>
        </div>
      </section>

      <section className="quick">
        <button disabled={!reachable} onClick={() => go('scan', 'start')}>
          <span className="ico"><ScanLine size={20} /></span>
          <span><b>Scan {profile ? `“${profile.name}”` : ''}</b><small>{status?.scanner?.adfLoaded ? 'Pages are waiting in the feeder' : 'From the feeder or the glass'}</small></span>
        </button>
        <button disabled={!reachable} onClick={() => go('print')}>
          <span className="ico"><Printer size={20} /></span>
          <span><b>Print a file</b><small>PDF, photos, Word, Excel, PowerPoint</small></span>
        </button>
        <button onClick={() => go('maintenance')}>
          <span className="ico"><CheckCircle2 size={20} /></span>
          <span><b>Check print quality</b><small>Nozzle check, cleaning, alignment</small></span>
        </button>
      </section>

      <section className="card">
        <div className="card-head"><h2>Recent activity</h2><button className="btn ghost" onClick={() => go('jobs')}>See all</button></div>
        {recent.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Nothing yet. Prints and scans from this PC will show up here.</p> : (
          <table className="list">
            <tbody>
              {recent.map((h) => (
                <tr key={h.id}>
                  <td style={{ width: 28 }}>{h.kind === 'scan' ? <ScanLine size={16} /> : h.kind === 'print' ? <Printer size={16} /> : <FileText size={16} />}</td>
                  <td>{h.title}</td>
                  <td className="muted num">{h.pages} page{h.pages === 1 ? '' : 's'}</td>
                  <td><span className={`pill ${h.status === 'ok' ? 'ok' : h.status === 'failed' ? 'crit' : h.status === 'pending' ? 'accent' : ''}`}>{h.status === 'ok' ? (h.kind === 'scan' ? 'Saved' : 'Printed') : h.status === 'pending' ? 'Printing' : h.status === 'failed' ? 'Failed' : 'Canceled'}</span></td>
                  <td className="muted" style={{ textAlign: 'right' }}>{timeAgo(h.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

/** "Kavin's HP Omen" -> "Kavin"; "priya.s" -> "Priya". */
function firstName(user: string): string {
  const base = user.split(/'s\b|[\s._-]/)[0] || user
  return base.charAt(0).toUpperCase() + base.slice(1)
}

function greeting(): string {
  const h = new Date().getHours()
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'
}
