import { useEffect, useState } from 'react'
import { ExternalLink, Loader2, Power } from 'lucide-react'
import type { PrinterDeviceSettings, PrinterDeviceSettingsPatch } from '@shared/types'
import { mediaLabel, mediaTypeLabel } from '@shared/media'
import type { WebInfo } from '../../../preload/api'
import { cleanError, useApp } from '../state'
import { Field, Toggle } from '../components'
import { PrinterLoggedIn, PrinterLoginForm, usePrinterLogin } from '../PrinterAccess'

function uptime(sec: number): string {
  if (!sec) return '–'
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60)
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`
}

const POWER_OFF_CHOICES = [
  { value: 0, label: 'Never' },
  { value: 15, label: 'After 15 minutes idle' },
  { value: 30, label: 'After 30 minutes idle' },
  { value: 60, label: 'After 1 hour idle' },
  { value: 120, label: 'After 2 hours idle' },
  { value: 240, label: 'After 4 hours idle' }
]

export function PrinterPage(): React.JSX.Element {
  const { status, caps } = useApp()
  const [web, setWeb] = useState<WebInfo | null>(null)
  useEffect(() => {
    // The printer's web server sometimes answers "not found" for a minute, so keep asking while this page is open.
    const load = (): void => { void window.printdock.webInfo().then((w) => { if (w) setWeb(w) }) }
    load()
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [])

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Printer settings</h1><p>What the printer reports about itself, and its own settings.</p></div>
        <button className="btn" onClick={() => void window.printdock.openPrinterWebPage()}><ExternalLink size={16} />Open the printer's web page</button>
      </div>
      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <DeviceSettingsCard online={!!status?.reachable} />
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
            <dt>Admin password</dt><dd>{!web ? '–' : web.passwordSet ? 'Set (needed to change settings)' : 'Not set'}</dd>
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

/** Power and quiet mode, read from and written to the printer's own settings. */
function DeviceSettingsCard({ online }: { online: boolean }): React.JSX.Element {
  const [login, setLogin] = usePrinterLogin()
  const [values, setValues] = useState<PrinterDeviceSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = !!login?.loggedIn && online

  useEffect(() => {
    if (!ready) return
    let live = true
    setError(null)
    window.printdock.deviceSettings()
      .then((v) => { if (live) setValues(v) })
      .catch((e) => {
        if (!live) return
        setError(cleanError(e))
        void window.printdock.printerLoginState().then(setLogin)
      })
    return () => { live = false }
  }, [ready, setLogin])

  const change = async (patch: PrinterDeviceSettingsPatch): Promise<void> => {
    if (!values) return
    setValues({ ...values, ...patch })
    setSaving(true)
    setError(null)
    try {
      setValues(await window.printdock.setDeviceSettings(patch))
    } catch (e) {
      setError(cleanError(e))
      void window.printdock.deviceSettings().then(setValues).catch(() => undefined)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="card stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>Power and sound</h2>
        {saving && <span className="small muted row" style={{ gap: 6 }}><Loader2 size={14} className="spin" />Saving…</span>}
      </div>
      {login && !login.loggedIn && <PrinterLoginForm state={login} onChange={setLogin} what="Changing these settings" />}
      {login?.loggedIn && !online && <p className="muted small" style={{ margin: 0 }}>The printer is off or not on the network, so its settings can't be read right now.</p>}
      {ready && !values && !error && <span className="small muted row" style={{ gap: 6 }}><Loader2 size={14} className="spin" />Reading the printer's settings…</span>}
      {ready && values && (
        <>
          <Toggle label="Switch on when I print" hint="The printer turns itself on when a print job arrives, from any device." on={values.autoPowerOn} disabled={saving} onChange={(v) => void change({ autoPowerOn: v })} />
          <Field label="Switch off by itself">
            <select className="select" value={values.autoPowerOffMin} disabled={saving} onChange={(e) => void change({ autoPowerOffMin: Number(e.target.value) })}>
              {POWER_OFF_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
          <div className="notice small"><Power size={16} /><div>The G4780 has no remote power switch, so these two settings stand in for one: it switches on when you print and off after the idle time you pick here.</div></div>
          <Toggle label="Quiet mode" hint="Prints more slowly but makes less noise." on={values.quietMode} disabled={saving} onChange={(v) => void change({ quietMode: v })} />
        </>
      )}
      {error && <div className="notice crit small">{error}</div>}
      {login?.loggedIn && <PrinterLoggedIn state={login} onChange={(s) => { setLogin(s); setValues(null) }} />}
    </section>
  )
}
