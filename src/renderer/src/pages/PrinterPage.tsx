import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { mediaLabel, mediaTypeLabel } from '@shared/media'
import type { WebInfo } from '../../../preload/api'
import { useApp } from '../state'

function uptime(sec: number): string {
  if (!sec) return '–'
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60)
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`
}

export function PrinterPage(): React.JSX.Element {
  const { status, caps } = useApp()
  const [web, setWeb] = useState<WebInfo | null>(null)
  useEffect(() => { void window.printdock.webInfo().then(setWeb) }, [])

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Printer settings</h1><p>What the printer reports about itself, and its own settings.</p></div>
        <button className="btn" onClick={() => void window.printdock.openPrinterWebPage()}><ExternalLink size={16} />Open the printer's web page</button>
      </div>
      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="card">
          <h2 style={{ marginBottom: 12 }}>About this printer</h2>
          <dl className="kv">
            <dt>Model</dt><dd>Canon PIXMA G4780 ({status?.model ?? caps?.model ?? '…'})</dd>
            <dt>Firmware</dt><dd>{status?.firmware || '–'}</dd>
            <dt>Network address</dt><dd className="mono">{status?.host}</dd>
            <dt>Wi-Fi</dt><dd>{web?.signal != null ? `Signal ${web.signal}%, link quality ${web.linkQuality}%` : '–'}</dd>
            <dt>Switched on for</dt><dd>{uptime(status?.upTimeSec ?? 0)}</dd>
            <dt>Speed</dt><dd>{status?.pagesPerMinute ? `${status.pagesPerMinute} pages/min black, ${status.pagesPerMinuteColor} colour` : '–'}</dd>
            <dt>Maintenance cartridge</dt><dd>{web?.maintenanceCartridge ?? 'MC-G07'}</dd>
            <dt>Admin password</dt><dd>{web?.passwordSet ? 'Set (needed to change settings)' : 'Not set'}</dd>
            <dt>Identifier</dt><dd className="mono small">{caps?.uuid ?? '–'}</dd>
          </dl>
        </section>
        <section className="card">
          <h2 style={{ marginBottom: 12 }}>What it can do</h2>
          <dl className="kv">
            <dt>Double-sided</dt><dd>{caps?.sides.includes('two-sided-long-edge') ? 'Automatic' : 'No'}</dd>
            <dt>Borderless</dt><dd>{caps?.marginsZero ? 'Yes, on photo paper' : 'No'}</dd>
            <dt>Scanner</dt><dd>{caps?.scanner ? `Glass + ${caps.scanner.feederCapacity || 35}-sheet feeder, up to ${Math.max(...(caps.scanner.platen?.resolutions ?? [600]))} dpi` : '–'}</dd>
            <dt>Paper sizes</dt><dd>{caps?.media.map(mediaLabel).join(', ') ?? '–'}</dd>
            <dt>Paper types</dt><dd>{caps?.mediaTypes.filter((t) => !t.startsWith('com.canon-mthagaki')).map(mediaTypeLabel).join(', ') ?? '–'}</dd>
          </dl>
        </section>
      </div>
    </div>
  )
}
