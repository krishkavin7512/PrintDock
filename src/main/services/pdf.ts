import { createHash } from 'node:crypto'
import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PDFDocument } from 'pdf-lib'
import { createWorker, type Worker } from 'tesseract.js'

export interface PdfPageInput {
  jpeg: Uint8Array
  width: number
  height: number
  dpi: number
}

/* ---------------------------------------------------------------- OCR */

let worker: Worker | null = null
let workerLangs = ''
let idleTimer: NodeJS.Timeout | null = null

export function tessdataDir(): string {
  const packaged = join(process.resourcesPath, 'tessdata')
  const dev = join(app.getAppPath(), 'resources', 'tessdata')
  return app.isPackaged && existsSync(packaged) ? packaged : dev
}

export function ocrAvailable(langs: string): boolean {
  return langs.split('+').every((l) => existsSync(join(tessdataDir(), `${l}.traineddata`)))
}

async function getWorker(langs: string, onProgress?: (p: number) => void): Promise<Worker> {
  if (idleTimer) clearTimeout(idleTimer)
  if (worker && workerLangs === langs) return worker
  if (worker) await worker.terminate().catch(() => undefined)
  worker = await createWorker(langs.split('+'), 1, {
    langPath: tessdataDir(),
    cachePath: join(tmpdir(), 'printdock-tessdata'),
    gzip: false,
    logger: (m) => { if (m.status === 'recognizing text') onProgress?.(m.progress) }
  })
  workerLangs = langs
  return worker
}

function releaseWorkerSoon(): void {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    void worker?.terminate().catch(() => undefined)
    worker = null
  }, 120000)
}

/** Recognises one page and returns a text-only PDF page (invisible, searchable text). */
async function ocrTextLayer(page: PdfPageInput, langs: string, onProgress?: (p: number) => void): Promise<Uint8Array | null> {
  const w = await getWorker(langs, onProgress)
  await w.setParameters({ user_defined_dpi: String(page.dpi) })
  const r = await w.recognize(Buffer.from(page.jpeg), { pdfTextOnly: true, pdfTitle: 'PrintDock OCR' }, { pdf: true, text: false, blocks: false })
  return r.data.pdf ? Uint8Array.from(r.data.pdf) : null
}

/* ---------------------------------------------------------------- PDF */

export interface BuildPdfOptions {
  title: string
  ocr: boolean
  langs: string
  onProgress?: (done: number, total: number, phase: string) => void
}

/** One page per scanned image, sized from its pixel dimensions and dpi; OCR text laid over it. */
/** OCR text layers by page image, so saving the same pages again doesn't read them twice. */
const ocrCache = new Map<string, Uint8Array>()

export async function buildPdf(pages: PdfPageInput[], opts: BuildPdfOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(opts.title)
  doc.setProducer('PrintDock')
  doc.setCreator('PrintDock (Canon G4780)')
  const useOcr = opts.ocr && ocrAvailable(opts.langs)
  try {
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i]
      const wPt = (p.width / p.dpi) * 72
      const hPt = (p.height / p.dpi) * 72
      const img = await doc.embedJpg(p.jpeg)
      const page = doc.addPage([wPt, hPt])
      page.drawImage(img, { x: 0, y: 0, width: wPt, height: hPt })
      if (useOcr) {
        opts.onProgress?.(i, pages.length, 'Reading text (OCR)')
        // Pages already read once (an auto-saved scan being saved again after an edit) come from the cache.
        const key = `${opts.langs}:${createHash('sha1').update(p.jpeg).digest('hex')}`
        let layer = ocrCache.get(key) ?? null
        if (!layer) {
          layer = await ocrTextLayer(p, opts.langs, (f) => opts.onProgress?.(i + f, pages.length, 'Reading text (OCR)')).catch(() => null)
          if (layer) { ocrCache.set(key, layer); if (ocrCache.size > 120) ocrCache.delete(ocrCache.keys().next().value!) }
        }
        if (layer) {
          const src = await PDFDocument.load(layer)
          const [emb] = await doc.embedPdf(src, [0])
          page.drawPage(emb, { x: 0, y: 0, width: wPt, height: hPt })
        }
      }
      opts.onProgress?.(i + 1, pages.length, 'Building PDF')
    }
  } finally {
    if (useOcr) releaseWorkerSoon()
  }
  return doc.save()
}

/* ---------------------------------------------------------------- orientation */

let osdWorker: Worker | null = null
let osdTimer: NodeJS.Timeout | null = null

/**
 * Tesseract's orientation-and-script detection. Pages fed into the feeder the
 * wrong way round come back upside down; this finds them so they can be turned.
 */
export async function detectOrientation(jpeg: Uint8Array): Promise<{ degrees: number; confidence: number }> {
  if (!existsSync(join(tessdataDir(), 'osd.traineddata'))) return { degrees: 0, confidence: 0 }
  if (osdTimer) clearTimeout(osdTimer)
  osdWorker ??= await createWorker('osd', 0, {
    langPath: tessdataDir(),
    cachePath: join(tmpdir(), 'printdock-tessdata'),
    gzip: false,
    legacyCore: true,
    legacyLang: true
  })
  try {
    await osdWorker.setParameters({ user_defined_dpi: '200' })
    const r = await osdWorker.detect(Buffer.from(jpeg))
    return { degrees: r.data.orientation_degrees ?? 0, confidence: r.data.orientation_confidence ?? 0 }
  } catch {
    return { degrees: 0, confidence: 0 } // too little text to tell
  } finally {
    osdTimer = setTimeout(() => { void osdWorker?.terminate().catch(() => undefined); osdWorker = null }, 120000)
  }
}

/** Text of a scanned page, for "copy text" in the review screen. */
export async function recognizeText(jpeg: Uint8Array, dpi: number, langs: string): Promise<string> {
  if (!ocrAvailable(langs)) throw new Error('OCR language files are missing. Reinstall PrintDock.')
  const w = await getWorker(langs)
  try {
    await w.setParameters({ user_defined_dpi: String(dpi) })
    const r = await w.recognize(Buffer.from(jpeg), {}, { text: true })
    return r.data.text
  } finally {
    releaseWorkerSoon()
  }
}
