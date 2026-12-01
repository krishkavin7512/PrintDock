import type { ScanColor, ScanSource, EsclCapabilities } from './escl'

/* ------------------------------------------------------------- printer */

export interface Marker {
  name: string
  color: string
  type: string
  level: number
  low: number
  high: number
}

export type PrinterState = 'idle' | 'printing' | 'stopped' | 'offline' | 'unknown'

export interface StateReason {
  keyword: string
  severity: 'error' | 'warning' | 'report'
  message: string
}

export interface PrinterStatus {
  reachable: boolean
  host: string
  model: string
  firmware: string
  state: PrinterState
  reasons: StateReason[]
  markers: Marker[]
  mediaReady: string[]
  queuedJobs: number
  upTimeSec: number
  pagesPerMinute: number
  pagesPerMinuteColor: number
  scanner: { state: string; adfLoaded: boolean } | null
  updatedAt: number
  error?: string
}

export interface PrinterCapabilities {
  model: string
  uuid: string
  media: string[]
  mediaDefault: string
  mediaTypes: string[]
  colorModes: string[]
  sides: string[]
  qualities: number[]
  scaling: string[]
  identifyActions: string[]
  documentFormats: string[]
  scanner: EsclCapabilities | null
}

export interface PrintJobInfo {
  id: number
  name: string
  state: 'pending' | 'held' | 'processing' | 'stopped' | 'canceled' | 'aborted' | 'completed' | 'unknown'
  reasons: string[]
  user: string
  impressions: number | null
  createdAt: number | null
  completedAt: number | null
}

/* ------------------------------------------------------------- print */

export type Sides = 'one-sided' | 'two-sided-long-edge' | 'two-sided-short-edge'
export type ColorMode = 'color' | 'monochrome'

export interface PrintOptions {
  copies: number
  sides: Sides
  color: ColorMode
  quality: 3 | 4 | 5
  media: string
  mediaType: string
  borderless: boolean
  fit: 'fit' | 'fill' | 'actual'
  pageRange: string
  orientation: 'auto' | 'portrait' | 'landscape'
}

export interface PrintPreset {
  id: string
  name: string
  emoji: string
  options: PrintOptions
}

/** One rendered page or chunk sent from the renderer to the main process. */
export interface PrintSubmitHeader {
  jobName: string
  options: PrintOptions
  pageCount: number
  source: string
}

/* ------------------------------------------------------------- scan */

export interface ScanProfile {
  id: string
  name: string
  emoji: string
  source: ScanSource
  color: ScanColor
  dpi: number
  area: string
  format: 'pdf' | 'jpeg'
  ocr: boolean
  removeBlank: boolean
  autoStraighten: boolean
  doubleSided: boolean
  folder: string
  filePattern: string
  afterScan: 'review' | 'save' | 'save-open'
}

export interface ScannedPage {
  id: string
  /** JPEG bytes as delivered by the scanner (or edited by the user). */
  jpeg: Uint8Array
  width: number
  height: number
  dpi: number
}

export interface ScanProgress {
  phase: 'starting' | 'scanning' | 'waiting' | 'done' | 'error' | 'canceled'
  pages: number
  message: string
}

export interface SaveScanRequest {
  pages: { jpeg: Uint8Array; width: number; height: number; dpi: number }[]
  format: 'pdf' | 'jpeg'
  ocr: boolean
  folder: string
  fileName: string
  open: boolean
}

/* ------------------------------------------------------------- history & stats */

export interface HistoryEntry {
  id: string
  kind: 'print' | 'scan' | 'maintenance'
  title: string
  pages: number
  color: boolean
  at: number
  user: string
  status: 'ok' | 'failed' | 'canceled'
  file?: string
  jobId?: number
  options?: Partial<PrintOptions>
}

export interface InkSample {
  at: number
  levels: Record<string, number>
}

/* ------------------------------------------------------------- settings */

export interface NotifySettings {
  desktop: boolean
  ntfy: boolean
  ntfyTopic: string
  ntfyServer: string
  haWebhook: string
  inkLow: boolean
  wasteInk: boolean
  errors: boolean
  offline: boolean
  jobDone: boolean
  scanDone: boolean
}

export interface AppSettings {
  printerHost: string
  theme: 'system' | 'light' | 'dark'
  startWithWindows: boolean
  closeToTray: boolean
  scanFolder: string
  ocrLanguages: string
  profiles: ScanProfile[]
  presets: PrintPreset[]
  defaultProfile: string
  notify: NotifySettings
  autoUpdate: boolean
  /** Shown once: the setup tour. */
  onboarded: boolean
}

/* ------------------------------------------------------------- printer web UI */

export interface PrinterSetting {
  id: string
  label: string
  description: string
  kind: 'toggle' | 'select' | 'action'
  value?: string | boolean
  options?: { value: string; label: string }[]
  needsPassword: boolean
  usesInk?: boolean
}

export interface MaintenanceAction {
  id: 'nozzle-check' | 'cleaning' | 'deep-cleaning' | 'head-alignment' | 'roller-cleaning' | 'bottom-plate-cleaning' | 'identify'
  label: string
  description: string
  usesInk: boolean
  usesPaper: boolean
}

/* ------------------------------------------------------------- IPC events */

export interface AppEvent {
  type: 'status' | 'jobs' | 'scan-progress' | 'print-progress' | 'navigate' | 'history' | 'settings' | 'update'
  payload: unknown
}

export interface UpdateState {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'none' | 'error'
  version?: string
  progress?: number
  message?: string
}
