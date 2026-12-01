import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const assetBase = new URL('./pdfjs/', document.baseURI).href

/**
 * Something that can draw one physical page onto a horizontal strip of a
 * 600 dpi canvas. `y0` is the strip's first row on the page; `rotated` asks
 * for the whole page turned 180° (back sides on "rotated" duplex printers).
 */
export interface PageSource {
  /** Natural size in points, for preview and orientation decisions. */
  widthPt: number
  heightPt: number
  draw(ctx: CanvasRenderingContext2D, page: PageBox, y0: number, rotated: boolean): Promise<void>
  thumbnail(maxPx: number): Promise<string>
}

/** The printable page in device pixels and where the content goes on it. */
export interface PageBox {
  W: number
  H: number
  /** Content placement after fit/fill/actual-size scaling, in device pixels. */
  x: number
  y: number
  w: number
  h: number
  /** Rotate content 90° to match paper orientation. */
  turn: boolean
}

export interface LoadedDoc {
  id: string
  name: string
  path: string
  kind: 'pdf' | 'image'
  pages: PageSource[]
  /** Raw file bytes, kept for reprints and photo layouts. */
  bytes: Uint8Array
  close: () => void
}

/* ------------------------------------------------------------------ PDF */

export async function loadPdf(bytes: Uint8Array, name: string, path: string): Promise<LoadedDoc> {
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: `${assetBase}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assetBase}standard_fonts/`,
    wasmUrl: `${assetBase}wasm/`,
    iccUrl: `${assetBase}iccs/`
  })
  const doc: PDFDocumentProxy = await task.promise
  const pages: PageSource[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i)
    const vp = p.getViewport({ scale: 1 })
    pages.push(pdfPageSource(p, vp.width, vp.height))
  }
  return { id: crypto.randomUUID(), name, path, kind: 'pdf', pages, bytes, close: () => void task.destroy() }
}

function pdfPageSource(p: PDFPageProxy, widthPt: number, heightPt: number): PageSource {
  return {
    widthPt, heightPt,
    async draw(ctx, box, y0, rotated) {
      // Base rotation turns the page to match the paper; +180 for rotated backs.
      const rotation = ((p.rotate + (box.turn ? 90 : 0) + (rotated ? 180 : 0)) % 360 + 360) % 360
      const natural = p.getViewport({ scale: 1, rotation })
      const scale = box.w / natural.width
      const viewport = p.getViewport({ scale, rotation })
      const x = rotated ? box.W - box.x - box.w : box.x
      const y = rotated ? box.H - box.y - box.h : box.y
      await p.render({
        canvas: ctx.canvas as HTMLCanvasElement,
        canvasContext: ctx,
        viewport,
        transform: [1, 0, 0, 1, x, y - y0],
        background: 'rgba(0,0,0,0)',
        intent: 'print'
      }).promise
    },
    async thumbnail(maxPx) {
      const vp0 = p.getViewport({ scale: 1 })
      const scale = maxPx / Math.max(vp0.width, vp0.height)
      const vp = p.getViewport({ scale })
      const c = document.createElement('canvas')
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height)
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
      await p.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise
      return c.toDataURL('image/jpeg', 0.8)
    }
  }
}

/* ------------------------------------------------------------------ images */

export function imageSource(bitmap: ImageBitmap, dpiHint = 300): PageSource {
  const widthPt = (bitmap.width / dpiHint) * 72
  const heightPt = (bitmap.height / dpiHint) * 72
  return {
    widthPt, heightPt,
    async draw(ctx, box, y0, rotated) {
      ctx.save()
      // Work in page coordinates: shift the strip, then optionally spin about the page centre.
      ctx.translate(0, -y0)
      if (rotated) { ctx.translate(box.W, box.H); ctx.rotate(Math.PI) }
      ctx.imageSmoothingQuality = 'high'
      if (box.turn) {
        ctx.translate(box.x + box.w, box.y)
        ctx.rotate(Math.PI / 2)
        ctx.drawImage(bitmap, 0, 0, box.h, box.w)
      } else {
        ctx.drawImage(bitmap, box.x, box.y, box.w, box.h)
      }
      ctx.restore()
    },
    async thumbnail(maxPx) {
      const s = maxPx / Math.max(bitmap.width, bitmap.height)
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(bitmap.width * s)); c.height = Math.max(1, Math.round(bitmap.height * s))
      c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height)
      return c.toDataURL('image/jpeg', 0.8)
    }
  }
}

export async function loadImage(bytes: Uint8Array, name: string, path: string): Promise<LoadedDoc> {
  const bitmap = await createImageBitmap(new Blob([bytes.slice()]), { imageOrientation: 'from-image' })
  return { id: crypto.randomUUID(), name, path, kind: 'image', pages: [imageSource(bitmap)], bytes, close: () => bitmap.close() }
}

/* ------------------------------------------------------------------ layout */

/**
 * Places content on the paper. "fit" keeps the whole page inside the sheet,
 * "fill" covers the sheet (cropping), "actual" uses the document's real size.
 */
export function placeContent(src: { widthPt: number; heightPt: number }, W: number, H: number, dpi: number, fit: 'fit' | 'fill' | 'actual', orientation: 'auto' | 'portrait' | 'landscape'): PageBox {
  const srcLandscape = src.widthPt > src.heightPt
  const paperLandscape = W > H
  const wantLandscape = orientation === 'auto' ? srcLandscape : orientation === 'landscape'
  const turn = wantLandscape !== paperLandscape
  const cw = turn ? src.heightPt : src.widthPt
  const ch = turn ? src.widthPt : src.heightPt
  let scale: number
  if (fit === 'actual') scale = dpi / 72
  else if (fit === 'fill') scale = Math.max(W / cw, H / ch)
  else scale = Math.min(W / cw, H / ch)
  const w = Math.round(cw * scale)
  const h = Math.round(ch * scale)
  return { W, H, w, h, x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), turn }
}
