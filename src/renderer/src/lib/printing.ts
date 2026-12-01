import { PwgPageEncoder } from '@shared/pwg'
import { pageGeometry, parseMediaKeyword } from '@shared/media'
import { parsePageRange } from '@shared/defaults'
import type { PrintOptions } from '@shared/types'
import { areaVsA4, type PrintShape } from '@shared/estimate'
import { collateFaces } from '@shared/collate'
import { placeContent, type PageSource } from './document'

const DPI = 600 // the G4780 only accepts 600 dpi raster
const STRIP = 1024

export interface PrintJobInput {
  jobName: string
  source: string
  pages: PageSource[]
  options: PrintOptions
  /** pwg-raster-document-sheet-back from the printer ("rotated" for the G4780). */
  sheetBack: string
}

/** What a job looks like for the time estimate. */
export function printShape(pageCount: number, o: PrintOptions): PrintShape | null {
  let faces: (number | null)[]
  try { faces = planFaces(pageCount, o) } catch { return null }
  const size = parseMediaKeyword(o.media)
  const duplex = o.sides !== 'one-sided'
  return {
    faces: faces.length,
    sheets: Math.ceil(faces.length / (duplex ? 2 : 1)),
    color: o.color === 'color',
    duplex,
    quality: o.quality,
    photo: o.borderless || (o.mediaType !== 'stationery' && !!o.mediaType),
    area: size ? areaVsA4(size.widthMm, size.heightMm) : 1
  }
}

export interface PrintRunProgress {
  stage: 'rendering' | 'sending' | 'done'
  page: number
  total: number
}

/** Expands pages into the exact sequence of sheet faces that goes to the printer. */
export function planFaces(pageCount: number, o: PrintOptions): (number | null)[] {
  const picked = parsePageRange(o.pageRange, pageCount)
  const duplex = o.sides !== 'one-sided'
  const one = duplex && picked.length % 2 === 1 ? [...picked, null] : [...picked] // blank back so copies start on a new sheet
  const out: (number | null)[] = []
  for (let c = 0; c < Math.max(1, o.copies); c++) out.push(...one)
  return out
}

/**
 * Renders every face at 600 dpi in horizontal strips, encodes PWG raster and
 * streams it to the main process, which sends it to the printer over IPP.
 */
export async function runPrint(input: PrintJobInput, onProgress: (p: PrintRunProgress) => void, signal: AbortSignal): Promise<number> {
  const { options: o } = input
  const size = parseMediaKeyword(o.media)
  if (!size) throw new Error(`Unknown paper size ${o.media}`)
  const g = pageGeometry(size, DPI)
  const planned = planFaces(input.pages.length, o)
  const faces = collateFaces(planned, o.sides)
  // For book-style double-sided printing the swapped sheet is also turned round, so the
  // page on top has its top edge pointing out of the printer.
  const turnRound = o.sides === 'two-sided-long-edge'
  const documentPages = new Set(faces.filter((f): f is number => f !== null)).size
  const token = await window.printdock.printBegin({
    jobName: input.jobName, options: o, rasterPages: faces.length, documentPages, source: input.source,
    size: { widthHmm: g.widthHmm, heightHmm: g.heightHmm }, shape: printShape(input.pages.length, o) ?? undefined
  })
  const canvas = document.createElement('canvas')
  canvas.width = g.widthPx
  canvas.height = STRIP
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const duplex = o.sides !== 'one-sided'
  try {
    for (let f = 0; f < faces.length; f++) {
      if (signal.aborted) throw new Error('Canceled')
      onProgress({ stage: 'rendering', page: f + 1, total: faces.length })
      const isBack = duplex && f % 2 === 1
      // "rotated" sheet-back: back faces of long-edge duplex are sent upside down.
      const rotated = isBack && input.sheetBack === 'rotated' && o.sides === 'two-sided-long-edge'
      const drawRotated = rotated !== turnRound
      const enc = new PwgPageEncoder({
        widthPx: g.widthPx, heightPx: g.heightPx, dpi: DPI, color: o.color === 'color',
        duplex, tumble: o.sides === 'two-sided-short-edge', widthPt: g.widthPt, heightPt: g.heightPt,
        mediaType: o.mediaType, pageSizeName: o.media, quality: o.quality, totalPages: faces.length,
        numCopies: 1, rotatedBack: rotated
      })
      const src = faces[f] === null ? null : input.pages[faces[f]!]
      const box = src ? placeContent(src, g.widthPx, g.heightPx, DPI, o.borderless ? 'fill' : o.fit, o.orientation) : null
      for (let y0 = 0; y0 < g.heightPx; y0 += STRIP) {
        const rows = Math.min(STRIP, g.heightPx - y0)
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        if (src && box) await src.draw(ctx, box, y0, drawRotated)
        enc.pushRgbaRows(ctx.getImageData(0, 0, g.widthPx, rows).data, rows)
        for (const chunk of enc.takeChunks()) await window.printdock.printChunk(token, chunk)
        await new Promise((r) => setTimeout(r, 0)) // keep the window responsive
      }
      for (const chunk of enc.finish()) await window.printdock.printChunk(token, chunk)
    }
    onProgress({ stage: 'sending', page: faces.length, total: faces.length })
    const jobId = await window.printdock.printFinish(token)
    onProgress({ stage: 'done', page: faces.length, total: faces.length })
    return jobId
  } catch (e) {
    await window.printdock.printAbort(token).catch(() => undefined)
    throw e
  }
}
