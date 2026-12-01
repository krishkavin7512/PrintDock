import { describe, expect, it } from 'vitest'
import { collateFaces } from '@shared/collate'

describe('output in reading order', () => {
  it('sends one-sided jobs last page first', () => {
    expect(collateFaces([0, 1, 2], 'one-sided')).toEqual([2, 1, 0])
  })
  it('sends double-sided jobs last sheet first, odd page second', () => {
    // Pages 1-3: sheet 1 = pages 1/2, sheet 2 = page 3 / blank.
    expect(collateFaces([0, 1, 2, null], 'two-sided-long-edge')).toEqual([null, 2, 1, 0])
    expect(collateFaces([0, 1, 2, 3], 'two-sided-short-edge')).toEqual([3, 2, 1, 0])
  })
})
