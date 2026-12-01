import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Bell, Download, FolderOpen, Radar, Trash2 } from 'lucide-react'
import type { AppSettings, NotifySettings, UpdateState } from '@shared/types'
import { useAction, useApp } from '../state'
import { Field, Seg, Toggle } from '../components'

export function Settings(): React.JSX.Element {
  const { settings, saveSettings } = useApp()
  const [host, setHost] = useState(settings?.printerHost ?? '')
  const [found, setFound] = useState<{ host: string; name: string; model: string }[] | null>(null)
  const [qr, setQr] = useState('')
  const [update, setUpdate] = useState<UpdateState>({ state: 'idle' })
  const [busy, run] = useAction()

  useEffect(() => window.printdock.on('update', setUpdate), [])
  useEffect(() => { if (settings) setHost(settings.printerHost) }, [settings?.printerHost])

  const n = settings?.notify
  const topicUrl = n ? `${(n.ntfyServer || 'https://ntfy.sh').replace(/\/+$/, '')}/${n.ntfyTopic}` : ''
  useEffect(() => { if (topicUrl) void QRCode.toDataURL(topicUrl, { margin: 1, width: 180 }).then(setQr) }, [topicUrl])

  if (!settings || !n) return <div className="page"><p className="muted">Loading…</p></div>
  const setN = (patch: Partial<NotifySettings>): Promise<void> => saveSettings({ notify: { ...n, ...patch } })
  const save = (patch: Partial<AppSettings>): Promise<void> => saveSettings(patch)

  return (
    <div className="page">
      <div className="page-head"><div><h1>App settings</h1><p>These settings belong to {window.printdock.user} on this PC. Other family members get their own.</p></div></div>

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="card stack">
          <h2>Printer</h2>
          <Field label="Printer address">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="input mono" value={host} onChange={(e) => setHost(e.target.value.trim())} />
              <button className="btn" disabled={!host || host === settings.printerHost} onClick={() => run(() => save({ printerHost: host }), 'Printer address saved')}>Save</button>
            </div>
          </Field>
          <p className="small muted" style={{ margin: 0 }}>The router keeps 192.168.1.14 reserved for the printer. If it ever moves, PrintDock looks for it automatically.</p>
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => run(async () => setFound(await window.printdock.discover()))}><Radar size={15} />Search the network</button>
          </div>
          {found && (found.length === 0 ? <p className="small muted">No printers answered.</p> : (
            <div className="files">
              {found.map((f) => (
                <div className="file" key={f.host}>
                  <span className="name">{f.model}</span><span className="mono muted">{f.host}</span>
                  <button className="btn" onClick={() => run(() => save({ printerHost: f.host }), `Using ${f.host}`)}>Use</button>
                </div>
              ))}
            </div>
          ))}
        </section>

        <section className="card stack">
          <h2>Appearance & startup</h2>
          <Field label="Theme">
            <Seg value={settings.theme} onChange={(v) => void save({ theme: v })} options={[{ value: 'system', label: 'Match Windows' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          </Field>
          <Toggle on={settings.startWithWindows} onChange={(v) => void save({ startWithWindows: v })} label="Start with Windows" hint="Opens quietly in the tray so alerts keep working" />
          <Toggle on={settings.closeToTray} onChange={(v) => void save({ closeToTray: v })} label="Keep running in the tray when closed" />
        </section>

        <section className="card stack">
          <div className="card-head" style={{ margin: 0 }}><h2>Alerts</h2><button className="btn" disabled={busy} onClick={() => run(async () => { const errs = await window.printdock.testNotification(); if (errs.length) throw new Error(errs.join('; ')) }, 'Test alert sent')}><Bell size={15} />Send a test</button></div>
          <Toggle on={n.desktop} onChange={(v) => void setN({ desktop: v })} label="Windows notifications" />
          <div className="divider" />
          <span className="label">Tell me when</span>
          <Toggle on={n.inkLow} onChange={(v) => void setN({ inkLow: v })} label="Ink is low" />
          <Toggle on={n.wasteInk} onChange={(v) => void setN({ wasteInk: v })} label="The maintenance cartridge is nearly full" />
          <Toggle on={n.errors} onChange={(v) => void setN({ errors: v })} label="The printer has a problem" hint="Paper jams, out of paper, open covers" />
          <Toggle on={n.offline} onChange={(v) => void setN({ offline: v })} label="The printer goes offline" />
          <Toggle on={n.jobDone} onChange={(v) => void setN({ jobDone: v })} label="A print job finishes" />
          <Toggle on={n.scanDone} onChange={(v) => void setN({ scanDone: v })} label="A scan is saved" />
        </section>

        <section className="card stack">
          <h2>Phone alerts (ntfy)</h2>
          <Toggle on={n.ntfy} onChange={(v) => void setN({ ntfy: v })} label="Send alerts to my phone" hint="Free ntfy app for Android and iPhone, no account needed" />
          <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
            {qr && <img src={qr} width={120} height={120} alt="QR code for the ntfy topic" style={{ borderRadius: 8, background: '#fff' }} />}
            <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
              <li>Install <b>ntfy</b> on your phone.</li>
              <li>Tap <b>+</b> and subscribe to this topic:<br /><span className="mono">{n.ntfyTopic}</span></li>
              <li>Or scan the code with the phone camera.</li>
              <li>Anyone with the topic name can read the alerts, so keep it private.</li>
            </ol>
          </div>
          <Field label="ntfy server"><input className="input mono" value={n.ntfyServer} onChange={(e) => void setN({ ntfyServer: e.target.value })} /></Field>
          <div className="divider" />
          <h3>Home Assistant</h3>
          <Field label="Webhook URL (optional)"><input className="input mono" placeholder="http://homeassistant.local:8123/api/webhook/printdock" value={n.haWebhook} onChange={(e) => void setN({ haWebhook: e.target.value.trim() })} /></Field>
          <p className="small muted" style={{ margin: 0 }}>PrintDock posts every alert as JSON with the ink levels, so an automation can make Alexa announce “black ink is low” or “scan saved”.</p>
        </section>

        <section className="card stack">
          <h2>Scanning</h2>
          <Field label="Default folder for scans">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="input" readOnly value={settings.scanFolder} />
              <button className="btn icon" onClick={async () => { const f = await window.printdock.pickFolder(settings.scanFolder); if (f) await save({ scanFolder: f, profiles: settings.profiles.map((p) => (p.folder === settings.scanFolder ? { ...p, folder: f } : p)) }) }}><FolderOpen size={16} /></button>
            </div>
          </Field>
          <Field label="Default profile (used by Home and the tray)">
            <select className="select" value={settings.defaultProfile} onChange={(e) => void save({ defaultProfile: e.target.value })}>
              {settings.profiles.map((p) => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
            </select>
          </Field>
          <span className="label">Profiles</span>
          {settings.profiles.map((p, i) => (
            <div key={p.id} className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="input" style={{ width: 48, textAlign: 'center' }} value={p.emoji} onChange={(e) => void save({ profiles: settings.profiles.map((x, j) => (j === i ? { ...x, emoji: e.target.value } : x)) })} />
              <input className="input" value={p.name} onChange={(e) => void save({ profiles: settings.profiles.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <input className="input mono" title="File name pattern: {name} {date} {time} {user}" value={p.filePattern} onChange={(e) => void save({ profiles: settings.profiles.map((x, j) => (j === i ? { ...x, filePattern: e.target.value } : x)) })} />
              <button className="btn ghost icon" title="Delete profile" disabled={settings.profiles.length <= 1} onClick={() => void save({ profiles: settings.profiles.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>
            </div>
          ))}
          <p className="small muted" style={{ margin: 0 }}>File names can use {'{name}'}, {'{date}'}, {'{time}'} and {'{user}'}. OCR reads English and Tamil.</p>
        </section>

        <section className="card stack">
          <h2>Print presets</h2>
          {settings.presets.map((p, i) => (
            <div key={p.id} className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="input" style={{ width: 48, textAlign: 'center' }} value={p.emoji} onChange={(e) => void save({ presets: settings.presets.map((x, j) => (j === i ? { ...x, emoji: e.target.value } : x)) })} />
              <input className="input" value={p.name} onChange={(e) => void save({ presets: settings.presets.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <button className="btn ghost icon" title="Delete preset" disabled={settings.presets.length <= 1} onClick={() => void save({ presets: settings.presets.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>
            </div>
          ))}
          <p className="small muted" style={{ margin: 0 }}>Make a new preset from the Print screen with “Save preset”.</p>
          <div className="divider" />
          <h2>Updates</h2>
          <Toggle on={settings.autoUpdate} onChange={(v) => void save({ autoUpdate: v })} label="Install updates automatically" hint="From the PrintDock releases on GitHub" />
          <div className="row">
            <button className="btn" onClick={() => void window.printdock.checkUpdates()}><Download size={15} />Check now</button>
            {update.state === 'ready' && <button className="btn primary" onClick={() => void window.printdock.installUpdate()}>Restart to update to {update.version}</button>}
            <span className="small muted">{update.state === 'checking' ? 'Checking…' : update.state === 'none' ? (update.message ?? 'You have the latest version.') : update.state === 'downloading' ? `Downloading… ${Math.round(update.progress ?? 0)}%` : update.state === 'error' ? `Couldn't check: ${update.message}` : update.state === 'available' ? `Version ${update.version} is downloading` : ''}</span>
          </div>
          <p className="small muted" style={{ margin: 0 }}>PrintDock {window.printdock.version} · <a href="#" onClick={(e) => { e.preventDefault(); void window.printdock.openExternal('https://github.com/krishkavin7512/PrintDock') }}>github.com/krishkavin7512/PrintDock</a></p>
        </section>
      </div>
    </div>
  )
}
