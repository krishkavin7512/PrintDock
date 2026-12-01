import type { AppSettings, PrintOptions, PrintPreset, ScanProfile } from './types'

export const DEFAULT_PRINTER_HOST = '192.168.1.14'

export const DEFAULT_PRINT_OPTIONS: PrintOptions = {
  copies: 1,
  sides: 'one-sided',
  color: 'color',
  quality: 4,
  media: 'iso_a4_210x297mm',
  mediaType: 'stationery',
  borderless: false,
  fit: 'fit',
  pageRange: '',
  orientation: 'auto'
}

export const DEFAULT_PRESETS: PrintPreset[] = [
  { id: 'everyday', name: 'Everyday', emoji: '📄', options: { ...DEFAULT_PRINT_OPTIONS } },
  { id: 'draft-bw', name: 'Draft B&W', emoji: '🖤', options: { ...DEFAULT_PRINT_OPTIONS, color: 'monochrome', quality: 3 } },
  { id: 'assignment', name: 'Assignment, double-sided', emoji: '📚', options: { ...DEFAULT_PRINT_OPTIONS, color: 'monochrome', sides: 'two-sided-long-edge' } },
  { id: 'photo', name: 'Photo 4 × 6', emoji: '🖼️', options: { ...DEFAULT_PRINT_OPTIONS, media: 'na_index-4x6_4x6in', mediaType: 'com.canon-mtgr', quality: 5, borderless: true, fit: 'fill' } }
]

export function defaultProfiles(folder: string): ScanProfile[] {
  const base = { folder, filePattern: '{name} {date} {time}', afterScan: 'review' as const, area: 'a4', autoStraighten: true, removeBlank: false, doubleSided: false }
  return [
    { ...base, id: 'document', name: 'Document to PDF', emoji: '📄', source: 'Feeder', color: 'Grayscale8', dpi: 200, format: 'pdf', ocr: true, removeBlank: true },
    { ...base, id: 'colour-doc', name: 'Colour document', emoji: '🎨', source: 'Feeder', color: 'RGB24', dpi: 200, format: 'pdf', ocr: true },
    { ...base, id: 'id-card', name: 'ID card / small item', emoji: '🪪', source: 'Platen', color: 'RGB24', dpi: 300, format: 'pdf', ocr: false, area: 'max', autoStraighten: false },
    { ...base, id: 'photo', name: 'Photo', emoji: '🖼️', source: 'Platen', color: 'RGB24', dpi: 600, format: 'jpeg', ocr: false, area: 'max', autoStraighten: false }
  ]
}

export function defaultSettings(scanFolder: string): AppSettings {
  return {
    printerHost: DEFAULT_PRINTER_HOST,
    theme: 'system',
    startWithWindows: true,
    closeToTray: true,
    scanFolder,
    ocrLanguages: 'eng+tam',
    profiles: defaultProfiles(scanFolder),
    presets: DEFAULT_PRESETS,
    defaultProfile: 'document',
    notify: {
      desktop: true,
      ntfy: false,
      ntfyTopic: '',
      ntfyServer: 'https://ntfy.sh',
      haWebhook: '',
      inkLow: true,
      wasteInk: true,
      errors: true,
      offline: true,
      jobDone: false,
      scanDone: true
    },
    autoUpdate: true,
    onboarded: false
  }
}

/** Expands "{name} {date} {time}" style file name patterns. */
export function expandPattern(pattern: string, vars: { name: string; at?: Date; user?: string; n?: number }): string {
  const at = vars.at ?? new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const date = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
  const time = `${pad(at.getHours())}.${pad(at.getMinutes())}.${pad(at.getSeconds())}`
  const out = pattern
    .replaceAll('{name}', vars.name)
    .replaceAll('{date}', date)
    .replaceAll('{time}', time)
    .replaceAll('{user}', vars.user ?? '')
    .replaceAll('{n}', String(vars.n ?? 1))
  return out.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/\s+/g, ' ').trim() || 'Scan'
}

/** "1-3, 5, 8-" -> zero-based page indexes within [0, total). Empty means all pages. */
export function parsePageRange(spec: string, total: number): number[] {
  const s = spec.trim()
  if (!s) return Array.from({ length: total }, (_, i) => i)
  const out = new Set<number>()
  for (const part of s.split(',')) {
    const p = part.trim()
    if (!p) continue
    const m = /^(\d*)\s*-\s*(\d*)$/.exec(p)
    if (m) {
      const a = m[1] ? Number(m[1]) : 1
      const b = m[2] ? Number(m[2]) : total
      for (let i = Math.max(1, a); i <= Math.min(total, b); i++) out.add(i - 1)
    } else if (/^\d+$/.test(p)) {
      const n = Number(p)
      if (n >= 1 && n <= total) out.add(n - 1)
    } else {
      throw new Error(`"${p}" isn't a page number or range`)
    }
  }
  return [...out].sort((x, y) => x - y)
}
