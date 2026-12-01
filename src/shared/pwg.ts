/**
 * PWG Raster (PWG 5102.4) writer. The G4780 accepts 600 dpi sRGB or sGray
 * 8-bit raster, so this is what PrintDock sends for every print job.
 *
 * File layout: "RaS2", then per page a 1796-byte header and the page bitmap,
 * compressed with the PWG line-repeat + PackBits-style run encoding.
 */

export const PWG_SYNC = Uint8Array.from([0x52, 0x61, 0x53, 0x32]) // "RaS2"
export const HEADER_SIZE = 1796

export interface PwgPageOptions {
  widthPx: number
  heightPx: number
  dpi: number
  /** true = sRGB (3 bytes/pixel), false = sGray (1 byte/pixel). */
  color: boolean
  duplex: boolean
  /** Short-edge binding. */
  tumble: boolean
  /** Page size in points. */
  widthPt: number
  heightPt: number
  mediaType: string
  pageSizeName: string
  /** IPP print-quality: 3 draft, 4 normal, 5 high. */
  quality: number
  totalPages: number
  numCopies: number
  /** Back side of a duplex sheet that was rotated 180° for "rotated" sheet-back printers. */
  rotatedBack: boolean
}

const CSPACE_SGRAY = 18
const CSPACE_SRGB = 19

function putString(view: Uint8Array, offset: number, s: string, max = 64): void {
  const bytes = new TextEncoder().encode(s).subarray(0, max - 1)
  view.set(bytes, offset)
}

export function encodePageHeader(o: PwgPageOptions): Uint8Array {
  const buf = new Uint8Array(HEADER_SIZE)
  const dv = new DataView(buf.buffer)
  const bpp = o.color ? 24 : 8
  const bytesPerLine = o.widthPx * (o.color ? 3 : 1)
  putString(buf, 0, 'PwgRaster') // MediaClass
  putString(buf, 128, o.mediaType) // MediaType
  dv.setUint32(272, o.duplex ? 1 : 0) // Duplex
  dv.setUint32(276, o.dpi); dv.setUint32(280, o.dpi) // HWResolution
  dv.setUint32(340, o.numCopies) // NumCopies
  dv.setUint32(352, o.widthPt); dv.setUint32(356, o.heightPt) // PageSize
  dv.setUint32(368, o.tumble ? 1 : 0) // Tumble
  dv.setUint32(372, o.widthPx) // Width
  dv.setUint32(376, o.heightPx) // Height
  dv.setUint32(384, 8) // BitsPerColor
  dv.setUint32(388, bpp) // BitsPerPixel
  dv.setUint32(392, bytesPerLine) // BytesPerLine
  dv.setUint32(396, 0) // ColorOrder: chunky
  dv.setUint32(400, o.color ? CSPACE_SRGB : CSPACE_SGRAY) // ColorSpace
  dv.setUint32(420, o.color ? 3 : 1) // NumColors
  dv.setUint32(452, o.totalPages) // TotalPageCount
  dv.setInt32(456, o.rotatedBack ? -1 : 1) // CrossFeedTransform
  dv.setInt32(460, o.rotatedBack ? -1 : 1) // FeedTransform
  dv.setUint32(464, 0); dv.setUint32(468, 0) // ImageBox left/top
  dv.setUint32(472, o.widthPx); dv.setUint32(476, o.heightPx) // ImageBox right/bottom
  dv.setUint32(480, 0x00ffffff) // AlternatePrimary (white)
  dv.setUint32(484, o.quality) // PrintQuality
  putString(buf, 1668, 'auto') // RenderingIntent
  putString(buf, 1732, o.pageSizeName) // PageSizeName
  return buf
}

/**
 * Encodes one line (already in device colour, no alpha) into `out`.
 * Codes 0..127 repeat the next pixel (code + 1) times; codes 129..255
 * introduce (257 - code) literal pixels.
 */
export function encodeLineInto(line: Uint8Array, bpp: number, out: Uint8Array, start: number): number {
  const pixels = line.length / bpp
  let o = start
  let i = 0
  while (i < pixels) {
    // Run of identical pixels?
    let run = 1
    const a = i * bpp
    if (bpp === 3) {
      const r = line[a], g = line[a + 1], b = line[a + 2]
      while (i + run < pixels && run < 128) {
        const q = (i + run) * 3
        if (line[q] !== r || line[q + 1] !== g || line[q + 2] !== b) break
        run++
      }
    } else {
      const v = line[a]
      while (i + run < pixels && run < 128 && line[i + run] === v) run++
    }
    if (run > 1) {
      out[o++] = run - 1
      for (let k = 0; k < bpp; k++) out[o++] = line[a + k]
      i += run
      continue
    }
    // Literal run: stop before the next pair of identical pixels.
    let lit = 1
    while (i + lit < pixels && lit < 128) {
      const n = i + lit
      if (n + 1 < pixels) {
        const p = n * bpp, q = p + bpp
        let eq = true
        for (let k = 0; k < bpp; k++) if (line[p + k] !== line[q + k]) { eq = false; break }
        if (eq) break
      }
      lit++
    }
    out[o++] = lit === 1 ? 0 : 257 - lit
    out.set(line.subarray(a, a + lit * bpp), o)
    o += lit * bpp
    i += lit
  }
  return o
}

/** Array-based wrapper kept for tests and small inputs. */
export function encodeLine(line: Uint8Array, bpp: number, out: number[]): void {
  const buf = new Uint8Array(line.length + Math.ceil(line.length / bpp / 128) + 2)
  const n = encodeLineInto(line, bpp, buf, 0)
  for (let i = 0; i < n; i++) out.push(buf[i])
}

/** Streaming page encoder: feed rows top to bottom, collect compressed chunks. */
export class PwgPageEncoder {
  private readonly bpp: number
  private readonly lineBytes: number
  private readonly worstLine: number
  private prev: Uint8Array | null = null
  private spare: Uint8Array | null = null
  private repeat = 0
  private rowsSeen = 0
  private chunks: Uint8Array[] = []
  private buf: Uint8Array
  private used = 0

  constructor(readonly opts: PwgPageOptions) {
    this.bpp = opts.color ? 3 : 1
    this.lineBytes = opts.widthPx * this.bpp
    this.worstLine = 1 + this.lineBytes + Math.ceil(opts.widthPx / 128) + 1
    this.buf = new Uint8Array(Math.max(4 << 20, this.worstLine * 4))
    this.chunks.push(encodePageHeader(opts))
  }

  /** rgba: tightly packed RGBA rows (canvas ImageData layout), `rows` rows wide `widthPx`. */
  pushRgbaRows(rgba: Uint8ClampedArray | Uint8Array, rows: number): void {
    const w = this.opts.widthPx
    for (let r = 0; r < rows; r++) {
      if (this.rowsSeen >= this.opts.heightPx) return
      const line = this.spare ?? new Uint8Array(this.lineBytes)
      this.spare = null
      const base = r * w * 4
      if (this.bpp === 3) {
        for (let x = 0, o = 0; x < w; x++, o += 3) {
          const s = base + x * 4
          const a = rgba[s + 3] / 255
          // Composite on white so transparent areas print as paper.
          line[o] = Math.round(rgba[s] * a + 255 * (1 - a))
          line[o + 1] = Math.round(rgba[s + 1] * a + 255 * (1 - a))
          line[o + 2] = Math.round(rgba[s + 2] * a + 255 * (1 - a))
        }
      } else {
        for (let x = 0; x < w; x++) {
          const s = base + x * 4
          const a = rgba[s + 3] / 255
          const y = 0.2126 * rgba[s] + 0.7152 * rgba[s + 1] + 0.0722 * rgba[s + 2]
          line[x] = Math.round(y * a + 255 * (1 - a))
        }
      }
      this.pushLine(line)
    }
  }

  /** Pads the page with white lines if fewer rows than heightPx were pushed. */
  private pushLine(line: Uint8Array): void {
    this.rowsSeen++
    if (this.prev && this.repeat < 255 && equalBytes(this.prev, line)) {
      this.repeat++
      this.spare = line // identical line: reuse its buffer for the next row
      return
    }
    this.flushLine()
    if (this.prev) this.spare = this.prev
    this.prev = line
    this.repeat = 0
  }

  private flushLine(): void {
    if (!this.prev) return
    if (this.used + this.worstLine > this.buf.length) this.drain()
    this.buf[this.used++] = this.repeat
    this.used = encodeLineInto(this.prev, this.bpp, this.buf, this.used)
  }

  private drain(): void {
    if (this.used) {
      this.chunks.push(this.buf.slice(0, this.used))
      this.used = 0
    }
  }

  /** Compressed bytes produced so far (excluding what is still buffered). */
  takeChunks(): Uint8Array[] {
    const out = this.chunks
    this.chunks = []
    return out
  }

  finish(): Uint8Array[] {
    if (this.rowsSeen < this.opts.heightPx) {
      const white = new Uint8Array(this.lineBytes).fill(255)
      while (this.rowsSeen < this.opts.heightPx) this.pushLine(white.slice())
    }
    this.flushLine()
    this.prev = null
    this.drain()
    return this.takeChunks()
  }
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Decoder used by the tests to prove the encoder round-trips. */
export function decodePage(data: Uint8Array, offset: number): { header: DataView; lines: Uint8Array[]; next: number } {
  const header = new DataView(data.buffer, data.byteOffset + offset, HEADER_SIZE)
  const width = header.getUint32(372)
  const height = header.getUint32(376)
  const bpp = header.getUint32(388) / 8
  let p = offset + HEADER_SIZE
  const lines: Uint8Array[] = []
  while (lines.length < height) {
    const repeat = data[p++] + 1
    const line = new Uint8Array(width * bpp)
    let x = 0
    while (x < width) {
      const code = data[p++]
      if (code <= 127) {
        const count = code + 1
        const px = data.subarray(p, p + bpp); p += bpp
        for (let c = 0; c < count; c++, x++) line.set(px, x * bpp)
      } else {
        const count = 257 - code
        line.set(data.subarray(p, p + count * bpp), x * bpp)
        p += count * bpp
        x += count
      }
    }
    for (let r = 0; r < repeat; r++) lines.push(line)
  }
  return { header, lines, next: p }
}
