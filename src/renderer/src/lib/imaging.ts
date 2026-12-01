/** Scan clean-up done in the window: rotate, crop, straighten, blank-page detection. */

export interface ScanImage {
  id: string
  jpeg: Uint8Array
  width: number
  height: number
  dpi: number
  thumb: string
  blank?: boolean
}

export async function decode(jpeg: Uint8Array): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([jpeg.slice()], { type: 'image/jpeg' }))
}

async function encode(canvas: HTMLCanvasElement, quality = 0.9): Promise<Uint8Array> {
  const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Encode failed'))), 'image/jpeg', quality))
  return new Uint8Array(await blob.arrayBuffer())
}

function thumbOf(src: CanvasImageSource, w: number, h: number, max = 360): string {
  const s = max / Math.max(w, h)
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s))
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.8)
}

export async function toScanImage(jpeg: Uint8Array, dpi: number): Promise<ScanImage> {
  const bmp = await decode(jpeg)
  const img: ScanImage = { id: crypto.randomUUID(), jpeg, width: bmp.width, height: bmp.height, dpi, thumb: thumbOf(bmp, bmp.width, bmp.height) }
  img.blank = isBlank(bmp)
  bmp.close()
  return img
}

async function transform(img: ScanImage, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, bmp: ImageBitmap) => void): Promise<ScanImage> {
  const bmp = await decode(img.jpeg)
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingQuality = 'high'
  draw(ctx, bmp)
  bmp.close()
  const jpeg = await encode(c)
  return { ...img, id: crypto.randomUUID(), jpeg, width: w, height: h, thumb: thumbOf(c, w, h) }
}

/** Quarter turns: 1 = 90° clockwise. */
export function rotate(img: ScanImage, quarters: number): Promise<ScanImage> {
  const q = ((quarters % 4) + 4) % 4
  if (q === 0) return Promise.resolve(img)
  const swap = q % 2 === 1
  const w = swap ? img.height : img.width
  const h = swap ? img.width : img.height
  return transform(img, w, h, (ctx, bmp) => {
    ctx.translate(w / 2, h / 2)
    ctx.rotate((q * Math.PI) / 2)
    ctx.drawImage(bmp, -img.width / 2, -img.height / 2)
  })
}

/** Crop rectangle in image pixels. */
export function crop(img: ScanImage, r: { x: number; y: number; w: number; h: number }): Promise<ScanImage> {
  const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y))
  const w = Math.min(img.width - x, Math.round(r.w)), h = Math.min(img.height - y, Math.round(r.h))
  return transform(img, w, h, (ctx, bmp) => ctx.drawImage(bmp, x, y, w, h, 0, 0, w, h))
}

/** Rotates by a small angle (degrees) about the centre, keeping the page size and filling corners white. */
export function rotateFine(img: ScanImage, degrees: number): Promise<ScanImage> {
  return transform(img, img.width, img.height, (ctx, bmp) => {
    ctx.translate(img.width / 2, img.height / 2)
    ctx.rotate((degrees * Math.PI) / 180)
    ctx.drawImage(bmp, -img.width / 2, -img.height / 2)
  })
}

/* ------------------------------------------------------------- analysis */

function grayscaleSample(bmp: ImageBitmap, targetW: number): { g: Uint8ClampedArray; w: number; h: number } {
  const s = Math.min(1, targetW / bmp.width)
  const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s))
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0, w, h)
  const d = ctx.getImageData(0, 0, w, h).data
  const g = new Uint8ClampedArray(w * h)
  for (let i = 0; i < w * h; i++) g[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000
  return { g, w, h }
}

/** A page is blank when almost nothing inside the margins is clearly darker than the paper. */
export function isBlank(bmp: ImageBitmap): boolean {
  const { g, w, h } = grayscaleSample(bmp, 300)
  const hist = new Array(256).fill(0)
  for (const v of g) hist[v]++
  // Paper brightness = the median.
  let acc = 0, paper = 255
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= g.length / 2) { paper = v; break } }
  const mx = Math.round(w * 0.06), my = Math.round(h * 0.05)
  let dark = 0, total = 0
  for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) {
    total++
    if (g[y * w + x] < paper - 60) dark++
  }
  return total > 0 && dark / total < 0.0015
}

/**
 * Estimates page skew from text lines: rotate the dark pixels by candidate
 * angles and keep the one whose row histogram is sharpest.
 */
export async function detectSkew(img: ScanImage): Promise<number> {
  const bmp = await decode(img.jpeg)
  const { g, w, h } = grayscaleSample(bmp, 900)
  bmp.close()
  const pts: number[] = []
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 2) if (g[y * w + x] < 110) pts.push(x - w / 2, y - h / 2)
  if (pts.length < 400) return 0
  let best = 0, bestScore = -1
  for (let a = -4; a <= 4.0001; a += 0.2) {
    const t = (a * Math.PI) / 180, sin = Math.sin(t), cos = Math.cos(t)
    const bins = new Float64Array(h * 2)
    for (let i = 0; i < pts.length; i += 2) {
      const yy = Math.round(pts[i] * sin + pts[i + 1] * cos + h)
      if (yy >= 0 && yy < bins.length) bins[yy]++
    }
    let score = 0
    for (let i = 1; i < bins.length; i++) { const d = bins[i] - bins[i - 1]; score += d * d }
    if (score > bestScore) { bestScore = score; best = a }
  }
  return Math.abs(best) < 0.3 ? 0 : best
}

export async function straighten(img: ScanImage): Promise<ScanImage> {
  // detectSkew returns the angle that flattens the text lines when the points
  // are rotated by it, which is the canvas rotation to apply (lines sloping
  // down-right by s give -s, i.e. turn the page back anticlockwise).
  const a = await detectSkew(img)
  return a === 0 ? img : rotateFine(img, a)
}

/** Rebuilds a page saved in the scan draft (same id, fresh thumbnail). */
export async function fromStored(meta: { id: string; width: number; height: number; dpi: number; blank?: boolean }, jpeg: Uint8Array): Promise<ScanImage> {
  const bmp = await decode(jpeg)
  const img: ScanImage = { id: meta.id, jpeg, width: bmp.width, height: bmp.height, dpi: meta.dpi, thumb: thumbOf(bmp, bmp.width, bmp.height), blank: meta.blank }
  bmp.close()
  return img
}

/** A tiny greyscale fingerprint (24 x 32) for comparing two scans of the same sheet side. */
export async function fingerprint(img: ScanImage): Promise<Float32Array> {
  const bmp = await decode(img.jpeg)
  const c = document.createElement('canvas')
  c.width = 24; c.height = 32
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0, 24, 32)
  bmp.close()
  const d = ctx.getImageData(0, 0, 24, 32).data
  const g = new Float32Array(24 * 32)
  let mean = 0
  for (let i = 0; i < g.length; i++) { g[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3; mean += g[i] }
  mean /= g.length
  let sd = 0
  for (const v of g) sd += (v - mean) ** 2
  sd = Math.sqrt(sd / g.length) || 1
  for (let i = 0; i < g.length; i++) g[i] = (g[i] - mean) / sd
  return g
}

/** Correlation of two fingerprints, also trying the second one upside down. 1 = identical. */
export function sameSide(a: Float32Array, b: Float32Array): number {
  let direct = 0, flipped = 0
  for (let i = 0; i < a.length; i++) { direct += a[i] * b[i]; flipped += a[i] * b[a.length - 1 - i] }
  return Math.max(direct, flipped) / a.length
}

/** The top and bottom of a page (where page numbers live), stacked into one small image for OCR. */
export async function headerFooterStrip(img: ScanImage, fraction = 0.12): Promise<Uint8Array> {
  const bmp = await decode(img.jpeg)
  const band = Math.round(bmp.height * fraction)
  const gap = 40
  const c = document.createElement('canvas')
  c.width = bmp.width
  c.height = band * 2 + gap
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.drawImage(bmp, 0, 0, bmp.width, band, 0, 0, bmp.width, band)
  ctx.drawImage(bmp, 0, bmp.height - band, bmp.width, band, 0, band + gap, bmp.width, band)
  bmp.close()
  return encode(c, 0.85)
}
