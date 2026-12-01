import { EventEmitter } from 'node:events'
import { getPrinterCapabilities, getStatus } from './ipp-client'
import { getScannerCapabilities, getScannerStatus } from './escl-client'
import { discoverPrinters } from './discovery'
import type { PrinterCapabilities, PrinterStatus } from '@shared/types'

export interface MonitorEvents {
  status: [PrinterStatus, PrinterStatus | null]
  capabilities: [PrinterCapabilities & { sheetBack: string; marginsZero: boolean }]
  hostChanged: [string]
}

/** Polls the printer, keeps the latest status and capabilities, and finds it again if it moves. */
export class PrinterMonitor extends EventEmitter<MonitorEvents> {
  status: PrinterStatus
  caps: (PrinterCapabilities & { sheetBack: string; marginsZero: boolean }) | null = null
  private timer: NodeJS.Timeout | null = null
  private failures = 0
  private fast = false
  private polling = false
  private searched = 0

  constructor(public host: string) {
    super()
    this.status = this.offline('Connecting…')
  }

  private offline(error: string): PrinterStatus {
    return {
      reachable: false, host: this.host, model: this.status?.model ?? 'Canon G4080 series', firmware: '',
      state: 'offline', reasons: [], markers: this.status?.markers ?? [], mediaReady: [], queuedJobs: 0,
      upTimeSec: 0, pagesPerMinute: 0, pagesPerMinuteColor: 0, scanner: null, updatedAt: Date.now(), error
    }
  }

  start(): void {
    void this.poll()
  }

  /** Faster polling while the window is visible. */
  setFast(fast: boolean): void {
    this.fast = fast
    this.schedule()
  }

  setHost(host: string): void {
    if (host === this.host) return
    this.host = host
    this.caps = null
    this.failures = 0
    this.emit('hostChanged', host)
    void this.poll()
  }

  refresh(): Promise<void> {
    return this.poll()
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer)
    const ms = !this.status.reachable ? 10000 : this.fast ? 4000 : 20000
    this.timer = setTimeout(() => void this.poll(), ms)
  }

  async loadCapabilities(): Promise<void> {
    const [printer, scanner] = await Promise.all([
      getPrinterCapabilities(this.host),
      getScannerCapabilities(this.host).catch(() => null)
    ])
    this.caps = { ...printer, scanner }
    this.emit('capabilities', this.caps)
  }

  private async poll(): Promise<void> {
    if (this.polling) return
    this.polling = true
    const prev = this.status
    try {
      const s = await getStatus(this.host)
      try {
        const sc = await getScannerStatus(this.host)
        s.scanner = { state: sc.state, adfLoaded: sc.adfLoaded }
      } catch { /* scanner part is optional */ }
      this.failures = 0
      this.status = s
      if (!this.caps) void this.loadCapabilities().catch(() => undefined)
      this.emit('status', s, prev)
    } catch (e) {
      this.failures++
      if (this.failures >= 2) {
        this.status = this.offline((e as Error).message)
        this.emit('status', this.status, prev)
      }
      if (this.failures >= 3 && Date.now() - this.searched > 60000) void this.findAgain()
    } finally {
      this.polling = false
      this.schedule()
    }
  }

  /** The reserved address stopped answering: look for the same printer by mDNS. */
  private async findAgain(): Promise<void> {
    this.searched = Date.now()
    const uuid = this.caps?.uuid.replace(/^urn:uuid:/, '').toLowerCase()
    const found = await discoverPrinters()
    const match = found.find((p) => (uuid && p.uuid === uuid)) ?? found.find((p) => /G4080|G4780|Canon/i.test(p.model))
    if (match && match.host !== this.host) this.setHost(match.host)
  }
}
