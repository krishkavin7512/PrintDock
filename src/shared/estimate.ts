/**
 * Time estimates for printing and scanning.
 *
 * A simple model of the PIXMA G4780 gives the first guess (from the speed the
 * printer reports and allowances for double-sided, quality, photo paper and
 * resolution). Every finished job is recorded with its real duration, and the
 * estimate is then scaled by how far off the model was on similar jobs.
 */

export interface PrintShape {
  /** Printed faces, including copies and blank backs of double-sided sheets. */
  faces: number
  sheets: number
  color: boolean
  duplex: boolean
  quality: 3 | 4 | 5
  /** Photo paper (glossy, matte...) or borderless. */
  photo: boolean
  /** Paper area relative to A4 (4x6 in is about 0.25). */
  area: number
}

export interface ScanShape {
  source: 'Feeder' | 'Platen'
  color: boolean
  dpi: number
  pages: number
}

export interface SaveShape {
  pages: number
  ocr: boolean
}

export type TimingSample =
  | { kind: 'print'; shape: PrintShape; seconds: number; at: number }
  | { kind: 'scan'; shape: ScanShape; seconds: number; at: number }
  | { kind: 'save'; shape: SaveShape; seconds: number; at: number }

export interface Speeds {
  /** Pages per minute the printer reports for black and colour. */
  ppm: number
  ppmColor: number
}

export interface Estimate {
  seconds: number
  /** How many of the user's own jobs shaped this estimate (0 = rated speed only). */
  learnedFrom: number
}

const DEFAULT_SPEEDS: Speeds = { ppm: 9, ppmColor: 4 }

/* ------------------------------------------------------------------ base model */

export function basePrintSeconds(s: PrintShape, speeds: Speeds = DEFAULT_SPEEDS): number {
  if (s.faces <= 0) return 0
  const ppm = Math.max(1, s.color ? speeds.ppmColor || DEFAULT_SPEEDS.ppmColor : speeds.ppm || DEFAULT_SPEEDS.ppm)
  const quality = s.quality === 3 ? 0.75 : s.quality === 5 ? 1.9 : 1
  // The G4780 reports 9 / 4 pages a minute but prints plain text a little faster than that.
  let perFace = (60 / (ppm * 1.2)) * quality
  if (s.photo) perFace = Math.max(perFace, 45 * Math.max(0.25, s.area) * 4 * (s.quality === 5 ? 1 : 0.7))
  // Double-sided: the sheet waits for the front to dry, then turns over.
  const duplexWait = s.duplex ? 2 * s.sheets : 0
  const preparing = 1 * s.faces // rendering and sending from the PC
  const warmUp = 6
  return warmUp + preparing + perFace * s.faces + duplexWait
}

export function baseScanSeconds(s: ScanShape): number {
  if (s.pages <= 0) return 0
  const startUp = 6
  const per300 = s.source === 'Feeder' ? (s.color ? 14 : 9) : (s.color ? 13 : 8)
  const perPage = Math.max(3, per300 * Math.max(0.35, s.dpi / 300))
  const cleanUp = 1.5 // turning upright and straightening on the PC
  return startUp + (perPage + cleanUp) * s.pages
}

export function baseSaveSeconds(s: SaveShape): number {
  return 1 + s.pages * (s.ocr ? 6 : 0.6)
}

/* ------------------------------------------------------------------ learning */

const printKey = (s: PrintShape): string => `${s.color ? 'c' : 'k'}${s.duplex ? 'd' : 's'}${s.quality}${s.photo ? 'p' : 'n'}`
const scanKey = (s: ScanShape): string => `${s.source}${s.color ? 'c' : 'k'}${s.dpi}`
const saveKey = (s: SaveShape): string => (s.ocr ? 'ocr' : 'plain')

function median(xs: number[]): number {
  const a = [...xs].sort((x, y) => x - y)
  const m = a.length >> 1
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}

/**
 * Ratio of real to modelled time over the user's recent jobs: the same kind of
 * job if there are any, otherwise all jobs of that type, pulled towards 1
 * when there are only a few.
 */
function correction(ratios: { key: string; r: number }[], key: string): { factor: number; n: number } {
  const same = ratios.filter((x) => x.key === key).slice(-10).map((x) => x.r)
  const pool = same.length ? same : ratios.slice(-10).map((x) => x.r)
  if (!pool.length) return { factor: 1, n: 0 }
  const weight = Math.min(1, pool.length / (same.length ? 3 : 6))
  const f = 1 + (median(pool) - 1) * weight
  return { factor: Math.min(4, Math.max(0.4, f)), n: pool.length }
}

const usable = (seconds: number, predicted: number): boolean => seconds > 0 && predicted > 0 && seconds / predicted < 10 && seconds / predicted > 0.1

export function estimatePrint(s: PrintShape, samples: TimingSample[], speeds?: Speeds): Estimate {
  const base = basePrintSeconds(s, speeds)
  const ratios = samples.flatMap((x) => {
    if (x.kind !== 'print') return []
    const p = basePrintSeconds(x.shape, speeds)
    return usable(x.seconds, p) ? [{ key: printKey(x.shape), r: x.seconds / p }] : []
  })
  const c = correction(ratios, printKey(s))
  return { seconds: base * c.factor, learnedFrom: c.n }
}

export function estimateScan(s: ScanShape, samples: TimingSample[]): Estimate {
  const base = baseScanSeconds(s)
  const ratios = samples.flatMap((x) => {
    if (x.kind !== 'scan') return []
    const p = baseScanSeconds(x.shape)
    return usable(x.seconds, p) ? [{ key: scanKey(x.shape), r: x.seconds / p }] : []
  })
  const c = correction(ratios, scanKey(s))
  return { seconds: base * c.factor, learnedFrom: c.n }
}

export function estimateSave(s: SaveShape, samples: TimingSample[]): Estimate {
  const base = baseSaveSeconds(s)
  const ratios = samples.flatMap((x) => {
    if (x.kind !== 'save') return []
    const p = baseSaveSeconds(x.shape)
    return usable(x.seconds, p) ? [{ key: saveKey(x.shape), r: x.seconds / p }] : []
  })
  const c = correction(ratios, saveKey(s))
  return { seconds: base * c.factor, learnedFrom: c.n }
}

/** "about 45 s", "about 2 min 10 s", "about 1 h 5 min". */
export function formatDuration(seconds: number): string {
  const s = Math.max(1, Math.round(seconds))
  if (s < 60) return `${s < 10 ? s : Math.round(s / 5) * 5} s`
  const m = Math.floor(s / 60), r = Math.round((s % 60) / 10) * 10
  if (m < 60) return r === 60 ? `${m + 1} min` : r ? `${m} min ${r} s` : `${m} min`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}

/** Paper area relative to A4, for photo-paper estimates. */
export const areaVsA4 = (widthMm: number, heightMm: number): number => (widthMm * heightMm) / (210 * 297)
