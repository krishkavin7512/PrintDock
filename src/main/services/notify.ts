import { Notification } from 'electron'
import type { AppSettings, PrinterStatus } from '@shared/types'

export interface Alert {
  key: string
  title: string
  body: string
  /** ntfy priority 1-5 */
  priority: number
  tags: string[]
  page?: string
}

type ShowWindow = (page?: string) => void
let showWindow: ShowWindow = () => undefined
export function onNotificationClick(fn: ShowWindow): void { showWindow = fn }

async function sendNtfy(s: AppSettings, a: Alert): Promise<void> {
  const server = (s.notify.ntfyServer || 'https://ntfy.sh').replace(/\/+$/, '')
  await fetch(`${server}/${encodeURIComponent(s.notify.ntfyTopic)}`, {
    method: 'POST',
    body: a.body,
    headers: {
      Title: a.title.replace(/[^\x20-\x7e]/g, ''),
      Priority: String(a.priority),
      Tags: a.tags.join(',')
    },
    signal: AbortSignal.timeout(8000)
  })
}

async function sendWebhook(s: AppSettings, a: Alert, status?: PrinterStatus): Promise<void> {
  await fetch(s.notify.haWebhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'printdock',
      event: a.key.split(':')[0],
      title: a.title,
      message: a.body,
      printer: status && {
        state: status.state,
        ink: Object.fromEntries(status.markers.map((m) => [m.name.toLowerCase(), m.level])),
        problems: status.reasons.map((r) => r.message)
      }
    }),
    signal: AbortSignal.timeout(8000)
  })
}

export async function deliver(s: AppSettings, a: Alert, status?: PrinterStatus): Promise<string[]> {
  const errors: string[] = []
  if (s.notify.desktop && Notification.isSupported()) {
    const n = new Notification({ title: a.title, body: a.body, silent: a.priority < 4 })
    n.on('click', () => showWindow(a.page))
    n.show()
  }
  if (s.notify.ntfy && s.notify.ntfyTopic) await sendNtfy(s, a).catch((e) => errors.push(`ntfy: ${e.message}`))
  if (s.notify.haWebhook) await sendWebhook(s, a, status).catch((e) => errors.push(`Home Assistant: ${e.message}`))
  return errors
}

/* ----------------------------------------------------------------- rules */

const fired = new Set<string>()

/** Compares two status snapshots and returns the alerts that just became true. */
export function evaluate(prev: PrinterStatus | null, next: PrinterStatus, s: AppSettings): Alert[] {
  const out: Alert[] = []
  const once = (a: Alert, active: boolean): void => {
    if (active && !fired.has(a.key)) { fired.add(a.key); out.push(a) }
    if (!active) fired.delete(a.key)
  }

  if (s.notify.offline) {
    once({ key: 'offline', title: 'Printer is offline', body: `PrintDock can't reach the printer at ${next.host}. Check that it is switched on and on Wi-Fi.`, priority: 3, tags: ['warning'], page: 'home' }, !next.reachable && !!prev)
  }
  if (!next.reachable) return out

  for (const m of next.markers) {
    if (m.level < 0) continue
    if (m.type === 'waste-ink') {
      if (s.notify.wasteInk) {
        once({ key: `waste:${m.name}`, title: 'Maintenance cartridge nearly full', body: `The waste-ink box is at ${m.level}%. Order an MC-G07 maintenance cartridge.`, priority: 3, tags: ['wastebasket'], page: 'home' }, m.level >= Math.min(m.high, 80))
      }
      continue
    }
    if (s.notify.inkLow) {
      // Hysteresis: re-arm only after a refill takes the level well above the threshold.
      const low = m.level <= m.low
      const key = `ink:${m.name}`
      if (low && !fired.has(key)) { fired.add(key); out.push({ key, title: `${m.name} ink is low`, body: `${m.name} is at about ${m.level}%. Top up the ${m.name.toLowerCase()} ink tank.`, priority: 4, tags: ['droplet'], page: 'home' }) }
      if (m.level > m.low + 10) fired.delete(key)
    }
  }

  if (s.notify.errors) {
    const before = new Set(prev?.reasons.map((r) => r.keyword) ?? [])
    for (const r of next.reasons) {
      if (r.severity === 'report' || r.keyword.startsWith('marker-supply')) continue
      if (!before.has(r.keyword)) out.push({ key: `reason:${r.keyword}`, title: r.severity === 'error' ? 'Printer needs attention' : 'Printer warning', body: r.message, priority: r.severity === 'error' ? 4 : 3, tags: ['printer'], page: 'home' })
    }
  }
  if (prev && !prev.reachable && s.notify.offline) {
    out.push({ key: 'online', title: 'Printer is back online', body: 'PrintDock can reach the printer again.', priority: 2, tags: ['white_check_mark'], page: 'home' })
  }
  return out
}
