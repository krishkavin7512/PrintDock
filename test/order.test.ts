import { describe, expect, it } from 'vitest'
import { duplexCandidates, parsePageNumber, pickOrder } from '../src/renderer/src/lib/order'

describe('page order from page numbers', () => {
  it('reads common page-number styles', () => {
    expect(parsePageNumber('PrintDock scan test - side 6 of 10')).toBe(6)
    expect(parsePageNumber('Chapter 2\nPage 14')).toBe(14)
    expect(parsePageNumber('some header\n- 7 -')).toBe(7)
    expect(parsePageNumber('3/12')).toBe(3)
    expect(parsePageNumber('Printed 2026')).toBeNull()
    expect(parsePageNumber('TOP')).toBeNull()
  })

  it('fixes a printed stack fed straight from the output tray (fully reversed)', () => {
    // Sides 1-10 on 5 sheets, 6 and 10 blank. First pass: backs, last sheet first; second pass: fronts in order.
    const first = [10, 8, 6, 4, 2]
    const second = [1, 3, 5, 7, 9]
    const num = (n: number): number | null => ([6, 10].includes(n) ? null : n)
    const { best, index } = pickOrder(duplexCandidates(first, second), num)
    expect(index).toBe(1) // the normal pairing, reversed
    expect(best.filter((n) => num(n) !== null)).toEqual([1, 2, 3, 4, 5, 7, 8, 9])
  })

  it('leaves the normal flow alone', () => {
    const first = [1, 3, 5]
    const second = [6, 4, 2]
    const { best, index } = pickOrder(duplexCandidates(first, second), (n) => n)
    expect(index).toBe(0)
    expect(best).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('does nothing without enough page numbers', () => {
    const { index } = pickOrder([[1, 2, 3], [3, 2, 1]], () => null)
    expect(index).toBe(0)
  })
})
