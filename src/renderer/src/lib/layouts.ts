import type { PhotoLayout } from '@shared/media'
import type { PageSource } from './document'

/**
 * Lays photos out in a grid of equal cells (passport sheets, contact sheets).
 * With one photo, every cell repeats it; with several, each fills one cell
 * and extra pages are added as needed.
 */
export function layoutPages(images: ImageBitmap[], layout: PhotoLayout, paper: { widthMm: number; heightMm: number }): PageSource[] {
  const margin = layout.borderless ? 0 : 5
  const usableW = paper.widthMm - 2 * margin
  const usableH = paper.heightMm - 2 * margin
  const cols = Math.max(1, Math.floor((usableW + layout.gapMm) / (layout.cellWmm + layout.gapMm)))
  const rows = Math.max(1, Math.floor((usableH + layout.gapMm) / (layout.cellHmm + layout.gapMm)))
  const perPage = cols * rows
  const gridW = cols * layout.cellWmm + (cols - 1) * layout.gapMm
  const gridH = rows * layout.cellHmm + (rows - 1) * layout.gapMm
  const ox = (paper.widthMm - gridW) / 2
  const oy = (paper.heightMm - gridH) / 2

  const cells: ImageBitmap[][] = []
  if (images.length === 1) cells.push(new Array(perPage).fill(images[0]))
  else for (let i = 0; i < images.length; i += perPage) cells.push(images.slice(i, i + perPage))

  const widthPt = (paper.widthMm / 25.4) * 72
  const heightPt = (paper.heightMm / 25.4) * 72

  return cells.map((pageImages) => {
    const drawAll = (ctx: CanvasRenderingContext2D, W: number, H: number, y0: number, rotated: boolean): void => {
      const s = W / paper.widthMm // device px per mm
      ctx.save()
      ctx.translate(0, -y0)
      if (rotated) { ctx.translate(W, H); ctx.rotate(Math.PI) }
      pageImages.forEach((img, k) => {
        const c = k % cols, r = Math.floor(k / cols)
        const x = (ox + c * (layout.cellWmm + layout.gapMm)) * s
        const y = (oy + r * (layout.cellHmm + layout.gapMm)) * s
        const w = layout.cellWmm * s, h = layout.cellHmm * s
        // Cover the cell, cropping the photo's longer side evenly.
        const scale = Math.max(w / img.width, h / img.height)
        const sw = w / scale, sh = h / scale
        ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h)
        if (!layout.borderless) {
          ctx.strokeStyle = 'rgba(0,0,0,0.25)'
          ctx.lineWidth = Math.max(1, s * 0.1)
          ctx.strokeRect(x, y, w, h) // thin cut guide
        }
      })
      ctx.restore()
    }
    return {
      widthPt, heightPt,
      async draw(ctx, box, y0, rotated) { drawAll(ctx, box.W, box.H, y0, rotated) },
      async thumbnail(maxPx) {
        const s = maxPx / Math.max(paper.widthMm, paper.heightMm)
        const c = document.createElement('canvas')
        c.width = Math.round(paper.widthMm * s); c.height = Math.round(paper.heightMm * s)
        const ctx = c.getContext('2d')!
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
        drawAll(ctx, c.width, c.height, 0, false)
        return c.toDataURL('image/jpeg', 0.85)
      }
    }
  })
}

export function cellsPerPage(layout: PhotoLayout, paper: { widthMm: number; heightMm: number }): number {
  const margin = layout.borderless ? 0 : 5
  const cols = Math.max(1, Math.floor((paper.widthMm - 2 * margin + layout.gapMm) / (layout.cellWmm + layout.gapMm)))
  const rows = Math.max(1, Math.floor((paper.heightMm - 2 * margin + layout.gapMm) / (layout.cellHmm + layout.gapMm)))
  return cols * rows
}
