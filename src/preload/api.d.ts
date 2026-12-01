import type {
  AppSettings, HistoryEntry, InkSample, PrinterCapabilities, PrinterDeviceSettings, PrinterDeviceSettingsPatch,
  PrinterJobProgress, PrinterJobResult, PrinterLoginState, PrinterStatus, PrintJobInfo,
  PrintOptions, SaveScanRequest, ScanProgress, UpdateState
} from '../shared/types'
import type { ScanColor, ScanSource } from '../shared/escl'
import type { PrintShape, TimingSample } from '../shared/estimate'
import type { DraftManifest } from '../main/services/drafts'

export interface StartScanArgs {
  source: ScanSource
  color: ScanColor
  dpi: number
  area: string
  intent: 'Document' | 'Photo' | 'TextAndGraphic' | 'Preview'
  region?: { x: number; y: number; w: number; h: number }
}

export interface PrintBeginArgs {
  jobName: string
  options: PrintOptions
  rasterPages: number
  documentPages: number
  source: string
  size: { widthHmm: number; heightHmm: number }
  shape?: PrintShape
}

export interface PrintProgressEvent {
  token: string
  phase: 'receiving' | 'sending' | 'queued' | 'printing' | 'done' | 'error' | 'canceled'
  sent?: number
  total?: number
  jobId?: number
  message?: string
}

export interface OpenedFile {
  path: string
  name: string
  kind: 'pdf' | 'image' | 'office' | 'unsupported'
  bytes: Uint8Array | null
}

export interface WebInfo {
  signal: number | null
  linkQuality: number | null
  maintenanceCartridge: string | null
  passwordSet: boolean
}

export type CapabilitiesWithRaster = PrinterCapabilities & { sheetBack: string; marginsZero: boolean }

export interface PrintDockApi {
  platform: string
  version: string
  user: string

  status(): Promise<PrinterStatus>
  capabilities(): Promise<CapabilitiesWithRaster | null>
  refresh(): Promise<PrinterStatus>
  webInfo(): Promise<WebInfo | null>
  jobs(which: 'completed' | 'not-completed'): Promise<PrintJobInfo[]>
  cancelJob(id: number): Promise<void>
  identify(): Promise<void>
  discover(): Promise<{ host: string; name: string; model: string }[]>

  startScan(args: StartScanArgs): Promise<number>
  cancelScan(): Promise<void>
  saveScan(req: SaveScanRequest): Promise<string[]>
  ocrText(jpeg: Uint8Array, dpi: number): Promise<string>
  orientation(jpeg: Uint8Array): Promise<{ degrees: number; confidence: number }>

  pathForFile(file: File): string
  pickFiles(): Promise<OpenedFile[]>
  openFiles(paths: string[]): Promise<OpenedFile[]>
  convertOffice(path: string): Promise<Uint8Array>
  printBegin(args: PrintBeginArgs): Promise<string>
  printChunk(token: string, chunk: Uint8Array): Promise<void>
  printFinish(token: string): Promise<number>
  printAbort(token: string): Promise<void>

  settings(): Promise<AppSettings>
  saveSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  history(): Promise<HistoryEntry[]>
  clearHistory(): Promise<void>
  inkSamples(): Promise<InkSample[]>
  testNotification(): Promise<string[]>
  pickFolder(current?: string): Promise<string | null>

  openPath(path: string): Promise<void>
  showInFolder(path: string): Promise<void>
  copyFile(path: string): Promise<boolean>
  openExternal(url: string): Promise<void>
  openPrinterWebPage(page?: string): Promise<void>
  openDriverMaintenance(): Promise<boolean>

  /** Printer admin pages (behind the printer's password). */
  printerLoginState(): Promise<PrinterLoginState>
  printerLogin(password: string, remember: boolean): Promise<PrinterLoginState>
  printerLogout(): Promise<PrinterLoginState>
  deviceSettings(): Promise<PrinterDeviceSettings>
  setDeviceSettings(patch: PrinterDeviceSettingsPatch): Promise<PrinterDeviceSettings>
  runPrinterJob(cgi: string): Promise<PrinterJobResult>
  cancelPrinterJob(): Promise<void>

  /** Unsaved scans kept on disk until saved or cleared. */
  draftPut(id: string, jpeg: Uint8Array): Promise<void>
  draftManifest(m: DraftManifest): Promise<void>
  draftLoad(): Promise<{ manifest: DraftManifest; images: Record<string, Uint8Array> } | null>
  draftClear(): Promise<void>
  timings(): Promise<TimingSample[]>
  addTiming(sample: TimingSample): Promise<void>
  windowControls(action: 'minimize' | 'maximize' | 'close'): Promise<void>

  checkUpdates(): Promise<void>
  installUpdate(): Promise<void>

  on(event: 'status', cb: (s: PrinterStatus) => void): () => void
  on(event: 'capabilities', cb: (c: CapabilitiesWithRaster) => void): () => void
  on(event: 'scan-progress', cb: (p: ScanProgress) => void): () => void
  on(event: 'scan-page', cb: (p: { index: number; jpeg: Uint8Array; dpi: number }) => void): () => void
  on(event: 'print-progress', cb: (p: PrintProgressEvent) => void): () => void
  on(event: 'navigate', cb: (page: string) => void): () => void
  on(event: 'open-files', cb: (paths: string[]) => void): () => void
  on(event: 'update', cb: (u: UpdateState) => void): () => void
  on(event: 'history', cb: () => void): () => void
  on(event: 'printer-job', cb: (p: PrinterJobProgress) => void): () => void
}

declare global {
  interface Window {
    printdock: PrintDockApi
  }
}
