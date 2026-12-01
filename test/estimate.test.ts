import { describe, expect, it } from 'vitest'
import { basePrintSeconds, estimatePrint, estimateScan, formatDuration, type PrintShape, type TimingSample } from '@shared/estimate'

const a4 = (over: Partial<PrintShape> = {}): PrintShape => ({ faces: 10, sheets: 10, color: false, duplex: false, quality: 4, photo: false, area: 1, ...over })

describe('time estimates', () => {
  it('charges more for colour, high quality and double-sided', () => {
    const plain = basePrintSeconds(a4())
    expect(basePrintSeconds(a4({ color: true }))).toBeGreaterThan(plain)
    expect(basePrintSeconds(a4({ quality: 5 }))).toBeGreaterThan(plain)
    expect(basePrintSeconds(a4({ quality: 3 }))).toBeLessThan(plain)
    expect(basePrintSeconds(a4({ duplex: true, sheets: 5 }))).toBeGreaterThan(plain)
    // 10 black pages at 9 a minute is a bit over a minute plus warm-up.
    expect(plain).toBeGreaterThan(70)
    expect(plain).toBeLessThan(110)
  })

  it('learns from real jobs of the same kind', () => {
    const shape = a4()
    const base = basePrintSeconds(shape)
    const samples: TimingSample[] = [1, 2, 3, 4].map((i) => ({ kind: 'print', shape, seconds: base * 1.5, at: i }))
    const e = estimatePrint(shape, samples)
    expect(e.learnedFrom).toBe(4)
    expect(e.seconds).toBeCloseTo(base * 1.5, 0)
  })

  it('trusts a single job only partly, and ignores wild outliers', () => {
    const shape = a4()
    const base = basePrintSeconds(shape)
    const one = estimatePrint(shape, [{ kind: 'print', shape, seconds: base * 2, at: 1 }])
    expect(one.seconds).toBeGreaterThan(base)
    expect(one.seconds).toBeLessThan(base * 2)
    const silly = estimatePrint(shape, [{ kind: 'print', shape, seconds: base * 50, at: 1 }])
    expect(silly.learnedFrom).toBe(0)
  })

  it('scales scanning with pages and resolution', () => {
    const s300 = estimateScan({ source: 'Feeder', color: true, dpi: 300, pages: 5 }, []).seconds
    const s600 = estimateScan({ source: 'Feeder', color: true, dpi: 600, pages: 5 }, []).seconds
    const s300x10 = estimateScan({ source: 'Feeder', color: true, dpi: 300, pages: 10 }, []).seconds
    expect(s600).toBeGreaterThan(s300)
    expect(s300x10).toBeGreaterThan(s300 * 1.6)
  })

  it('formats durations the way people say them', () => {
    expect(formatDuration(7)).toBe('7 s')
    expect(formatDuration(43)).toBe('45 s')
    expect(formatDuration(95)).toBe('1 min 40 s')
    expect(formatDuration(120)).toBe('2 min')
    expect(formatDuration(3725)).toBe('1 h 2 min')
  })
})
