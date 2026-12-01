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
  /** Files written by an earlier save of the same scan, to overwrite after an edit. */
  replace?: string[]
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
  status: 'ok' | 'failed' | 'canceled' | 'pending'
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

/** Whether PrintDock holds a logged-in session with the printer's admin pages. */
export interface PrinterLoginState {
  loggedIn: boolean
  /** A login is saved (encrypted for this Windows user) and is used automatically. */
  remembered: boolean
  /** Windows can encrypt a saved login on this PC. */
  canRemember: boolean
  error?: string
}

/** Printer settings that live behind the admin password. */
export interface PrinterDeviceSettings {
  quietMode: boolean
  /** Minutes of inactivity before the printer switches itself off; 0 = never. */
  autoPowerOffMin: number
  /** Switches on by itself when a print job arrives. */
  autoPowerOn: boolean
}

export type PrinterDeviceSettingsPatch = Partial<PrinterDeviceSettings>

export interface PrinterJobResult {
  outcome: 'done' | 'error' | 'cancelled'
  message?: string
}

export interface PrinterJobProgress {
  cgi: string
  state: 'starting' | 'running' | 'attention'
  message?: string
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
