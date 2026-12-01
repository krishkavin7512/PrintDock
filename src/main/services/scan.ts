import { existsSync, promises as fs } from 'node:fs'
import { join } from 'node:path'
import { mmToU, SCAN_AREAS, type ScanColor, type ScanSource } from '@shared/escl'
import type { SaveScanRequest, ScanProgress } from '@shared/types'
import { getScannerStatus, scan } from '../printer/escl-client'
import { buildPdf } from './pdf'
import { addHistory } from '../store'

export interface StartScan {
  source: ScanSource
  color: ScanColor
  dpi: number
  area: string
  intent: 'Document' | 'Photo' | 'TextAndGraphic' | 'Preview'
  /** Glass only: a region picked on the preview, in 1/300 inch. */
  region?: { x: number; y: number; w: number; h: number }
}

export interface ScanPageEvent {
  index: number
  jpeg: Uint8Array
  dpi: number
}

let current: AbortController | null = null

export function cancelScan(): void {
  current?.abort()
}

export async function startScan(host: string, req: StartScan, progress: (p: ScanProgress) => void, page: (e: ScanPageEvent) => void): Promise<number> {
  if (current) throw new Error('A scan is already running.')
  const status = await getScannerStatus(host)
  if (req.source === 'Feeder' && !status.adfLoaded) {
    throw new Error('The document feeder is empty. Put the pages face up in the feeder on top of the printer, or switch to the glass.')
  }
  const area = SCAN_AREAS.find((a) => a.id === req.area) ?? SCAN_AREAS[0]
  // The feeder can't start part-way across the page, and it accepts up to legal length.
  const region = req.source === 'Platen' ? req.region : undefined
  const widthU = Math.min(region?.w ?? mmToU(area.widthMm), 2550)
  const heightU = Math.min(region?.h ?? mmToU(area.heightMm), req.source === 'Feeder' ? 4200 : 3508)
  current = new AbortController()
  progress({ phase: 'starting', pages: 0, message: 'Starting the scanner…' })
  try {
    const n = await scan(host, {
      source: req.source, color: req.color, dpi: req.dpi, intent: req.intent,
      widthU, heightU, xOffsetU: region?.x ?? 0, yOffsetU: region?.y ?? 0, format: 'image/jpeg'
    }, {
      onStarted: () => progress({ phase: 'scanning', pages: 0, message: req.source === 'Feeder' ? 'Feeding page 1…' : 'Scanning the glass…' }),
      onWaiting: (i) => progress({ phase: 'scanning', pages: i, message: req.source === 'Feeder' ? `Feeding page ${i + 1}…` : 'Scanning…' }),
      onPage: (jpeg, index) => page({ index, jpeg: new Uint8Array(jpeg), dpi: req.dpi })
    }, current.signal)
    progress({ phase: 'done', pages: n, message: n === 1 ? '1 page scanned' : `${n} pages scanned` })
    return n
  } catch (e) {
    const canceled = current.signal.aborted
    progress({ phase: canceled ? 'canceled' : 'error', pages: 0, message: canceled ? 'Scan canceled' : (e as Error).message })
    if (!canceled) throw e
    return 0
  } finally {
    current = null
  }
}

function uniquePath(folder: string, name: string, ext: string): string {
  let p = join(folder, `${name}${ext}`)
  for (let i = 2; existsSync(p); i++) p = join(folder, `${name} (${i})${ext}`)
  return p
}

export async function saveScan(req: SaveScanRequest, langs: string, progress: (p: ScanProgress) => void): Promise<string[]> {
  await fs.mkdir(req.folder, { recursive: true })
  const files: string[] = []
  if (req.format === 'pdf') {
    const bytes = await buildPdf(req.pages, {
      title: req.fileName, ocr: req.ocr, langs,
      onProgress: (done, total, phase) => progress({ phase: 'scanning', pages: Math.floor(done), message: `${phase}: page ${Math.min(total, Math.floor(done) + 1)} of ${total}` })
    })
    // Saving again after an edit overwrites the same file instead of making "Scan (2).pdf".
    const p = req.replace?.[0] ?? uniquePath(req.folder, req.fileName, '.pdf')
    await fs.writeFile(p, bytes)
    files.push(p)
  } else {
    for (const old of req.replace ?? []) await fs.rm(old, { force: true })
    for (let i = 0; i < req.pages.length; i++) {
      const p = uniquePath(req.folder, req.pages.length > 1 ? `${req.fileName} p${i + 1}` : req.fileName, '.jpg')
      await fs.writeFile(p, req.pages[i].jpeg)
      files.push(p)
    }
  }
  if (!req.replace) await addHistory({ kind: 'scan', title: req.fileName, pages: req.pages.length, color: true, status: 'ok', file: files[0] })
  progress({ phase: 'done', pages: req.pages.length, message: 'Saved' })
  return files
}
