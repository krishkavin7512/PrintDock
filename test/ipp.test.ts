import { describe, expect, it } from 'vitest'
import { decodeResponse, encodeRequest, Op, Tag, Group } from '@shared/ipp'

/** Builds a fake printer response by hand, independent of the encoder. */
function fakeResponse(): Uint8Array {
  const b: number[] = []
  const u16 = (n: number): void => { b.push(n >> 8, n & 255) }
  const i32 = (n: number): void => { b.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255) }
  const attr = (tag: number, name: string, value: number[] | string): void => {
    b.push(tag); u16(name.length); b.push(...Buffer.from(name))
    const v = typeof value === 'string' ? [...Buffer.from(value)] : value
    u16(v.length); b.push(...v)
  }
  b.push(2, 0); u16(0x0000); i32(7)
  b.push(Group.operation)
  attr(Tag.charset, 'attributes-charset', 'utf-8')
  b.push(Group.printer)
  attr(Tag.enum, 'printer-state', [0, 0, 0, 3])
  attr(Tag.keyword, 'marker-names', 'Black')
  attr(Tag.keyword, '', 'Cyan')
  attr(Tag.integer, 'marker-levels', [0, 0, 0, 70])
  attr(Tag.integer, '', [0, 0, 0, 90])
  attr(Tag.boolean, 'printer-is-accepting-jobs', [1])
  attr(Tag.resolution, 'printer-resolution-default', [0, 0, 2, 88, 0, 0, 2, 88, 3])
  attr(Tag.rangeOfInteger, 'copies-supported', [0, 0, 0, 1, 0, 0, 0, 99])
  // media-col-ready { media-size { x-dimension 21000 } media-type "stationery" }
  attr(Tag.begCollection, 'media-col-ready', [])
  attr(Tag.memberAttrName, '', 'media-size')
  attr(Tag.begCollection, '', [])
  attr(Tag.memberAttrName, '', 'x-dimension')
  attr(Tag.integer, '', [0, 0, 0x52, 0x08])
  attr(Tag.endCollection, '', [])
  attr(Tag.memberAttrName, '', 'media-type')
  attr(Tag.keyword, '', 'stationery')
  attr(Tag.endCollection, '', [])
  b.push(Group.job)
  attr(Tag.integer, 'job-id', [0, 0, 0, 42])
  b.push(Group.job)
  attr(Tag.integer, 'job-id', [0, 0, 0, 43])
  b.push(Group.end)
  return Uint8Array.from(b)
}

describe('IPP decoding', () => {
  const res = decodeResponse(fakeResponse())

  it('reads the header', () => {
    expect(res.version).toBe('2.0')
    expect(res.statusCode).toBe(0)
    expect(res.requestId).toBe(7)
  })

  it('reads multi-valued printer attributes', () => {
    expect(res.printer['printer-state']).toEqual([3])
    expect(res.printer['marker-names']).toEqual(['Black', 'Cyan'])
    expect(res.printer['marker-levels']).toEqual([70, 90])
    expect(res.printer['printer-is-accepting-jobs']).toEqual([true])
  })

  it('reads resolution and range values', () => {
    expect(res.printer['printer-resolution-default'][0]).toEqual({ x: 600, y: 600, units: 3 })
    expect(res.printer['copies-supported'][0]).toEqual({ lower: 1, upper: 99 })
  })

  it('reads nested collections', () => {
    expect(res.printer['media-col-ready'][0]).toEqual({ 'media-size': { 'x-dimension': 21000 }, 'media-type': 'stationery' })
  })

  it('splits job groups', () => {
    expect(res.jobs.map((j) => j['job-id'][0])).toEqual([42, 43])
  })
})

describe('IPP encoding', () => {
  it('round-trips a Print-Job request with a media-col collection', () => {
    const bytes = encodeRequest({
      operation: Op.PrintJob,
      requestId: 9,
      operationAttrs: {
        'printer-uri': 'ipp://printer/ipp/print',
        'requesting-user-name': 'kavin',
        'document-format': 'image/pwg-raster'
      },
      jobAttrs: {
        copies: 2,
        sides: 'two-sided-long-edge',
        'print-quality': 5,
        'media-col': {
          'media-size': { 'x-dimension': 21000, 'y-dimension': 29700 },
          'media-type': 'stationery',
          'media-top-margin': 0
        }
      }
    })
    // The decoder reads request bytes too: same layout, operation id in place of status.
    const back = decodeResponse(bytes)
    expect(back.statusCode).toBe(Op.PrintJob)
    expect(back.requestId).toBe(9)
    expect(back.operation['attributes-charset']).toEqual(['utf-8'])
    expect(back.operation['printer-uri']).toEqual(['ipp://printer/ipp/print'])
    const job = back.jobs[0]
    expect(job.copies).toEqual([2])
    expect(job['print-quality']).toEqual([5])
    expect(job['media-col'][0]).toEqual({
      'media-size': { 'x-dimension': 21000, 'y-dimension': 29700 },
      'media-type': 'stationery',
      'media-top-margin': 0
    })
  })

  it('writes enum tags for enum attributes', () => {
    const bytes = encodeRequest({ operation: Op.GetJobs, operationAttrs: {}, jobAttrs: { 'print-quality': 4 } })
    const i = Buffer.from(bytes).indexOf(Buffer.from('print-quality'))
    expect(bytes[i - 3]).toBe(Tag.enum)
  })
})
