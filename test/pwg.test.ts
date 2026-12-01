import { describe, expect, it } from 'vitest'
import { decodePage, encodeLine, HEADER_SIZE, PwgPageEncoder, type PwgPageOptions } from '@shared/pwg'

const opts = (over: Partial<PwgPageOptions> = {}): PwgPageOptions => ({
  widthPx: 300, heightPx: 40, dpi: 600, color: true, duplex: false, tumble: false,
  widthPt: 36, heightPt: 5, mediaType: 'stationery', pageSizeName: 'iso_a4_210x297mm',
  quality: 4, totalPages: 1, numCopies: 1, rotatedBack: false, ...over
})

function rgbaRows(width: number, rows: number, fn: (x: number, y: number) => [number, number, number, number]): Uint8ClampedArray {
  const a = new Uint8ClampedArray(width * rows * 4)
  for (let y = 0; y < rows; y++) for (let x = 0; x < width; x++) a.set(fn(x, y), (y * width + x) * 4)
  return a
}

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

describe('PWG line encoding', () => {
  it('encodes a run of identical pixels as one repeat code', () => {
    const out: number[] = []
    encodeLine(Uint8Array.from([7, 7, 7, 7]), 1, out)
    expect(out).toEqual([3, 7])
  })

  it('encodes literal pixels with 257 - count', () => {
    const out: number[] = []
    encodeLine(Uint8Array.from([1, 2, 3]), 1, out)
    expect(out).toEqual([254, 1, 2, 3])
  })

  it('caps runs at 128 pixels', () => {
    const out: number[] = []
    encodeLine(new Uint8Array(200).fill(9), 1, out)
    expect(out).toEqual([127, 9, 71, 9])
  })
})

describe('PWG page encoder', () => {
  it('writes a 1796-byte header with the right geometry and colour space', () => {
    const enc = new PwgPageEncoder(opts({ color: false }))
    const page = concat(enc.finish())
    const dv = new DataView(page.buffer)
    expect(page.length).toBeGreaterThan(HEADER_SIZE)
    expect(new TextDecoder().decode(page.subarray(0, 9))).toBe('PwgRaster')
    expect(dv.getUint32(372)).toBe(300)
    expect(dv.getUint32(376)).toBe(40)
    expect(dv.getUint32(388)).toBe(8)
    expect(dv.getUint32(400)).toBe(18)
  })

  it('round-trips a colour gradient with repeated lines', () => {
    const o = opts()
    const enc = new PwgPageEncoder(o)
    // 10 identical white rows, then 30 rows of a horizontal gradient that changes every 5 rows.
    enc.pushRgbaRows(rgbaRows(300, 10, () => [255, 255, 255, 255]), 10)
    enc.pushRgbaRows(rgbaRows(300, 30, (x, y) => [x % 256, Math.floor(y / 5) * 20, 200, 255]), 30)
    const page = concat(enc.finish())
    const { lines } = decodePage(page, 0)
    expect(lines).toHaveLength(40)
    expect([...lines[0].subarray(0, 6)]).toEqual([255, 255, 255, 255, 255, 255])
    expect([...lines[10].subarray(0, 6)]).toEqual([0, 0, 200, 1, 0, 200])
    expect([...lines[39].subarray(3 * 299, 3 * 300)]).toEqual([299 % 256, 100, 200])
  })

  it('composites transparent pixels onto white and converts to grey', () => {
    const enc = new PwgPageEncoder(opts({ color: false, heightPx: 1, widthPx: 2 }))
    enc.pushRgbaRows(Uint8ClampedArray.from([0, 0, 0, 0, 0, 0, 0, 255]), 1)
    const { lines } = decodePage(concat(enc.finish()), 0)
    expect([...lines[0]]).toEqual([255, 0])
  })

  it('pads short pages with white lines', () => {
    const enc = new PwgPageEncoder(opts({ heightPx: 12 }))
    enc.pushRgbaRows(rgbaRows(300, 2, () => [0, 0, 0, 255]), 2)
    const { lines } = decodePage(concat(enc.finish()), 0)
    expect(lines).toHaveLength(12)
    expect(lines[11][0]).toBe(255)
  })
})
