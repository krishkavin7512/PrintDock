/**
 * Read-only checks against a real printer. Run with:
 *   $env:PRINTER = '192.168.1.14'; npx vitest run test/live.test.ts
 */
import { describe, expect, it } from 'vitest'
import { getJobs, getPrinterCapabilities, getStatus } from '../src/main/printer/ipp-client'
import { getScannerCapabilities, getScannerStatus } from '../src/main/printer/escl-client'

const host = process.env.PRINTER

describe.skipIf(!host)('live printer (read-only)', () => {
  it('reads status, ink and paper', async () => {
    const s = await getStatus(host!)
    console.log(JSON.stringify({ model: s.model, state: s.state, reasons: s.reasons, markers: s.markers.map((m) => `${m.name}:${m.level}`), media: s.mediaReady }, null, 1))
    expect(s.markers.length).toBeGreaterThan(0)
  })

  it('reads capabilities', async () => {
    const c = await getPrinterCapabilities(host!)
    console.log(JSON.stringify({ media: c.media.length, types: c.mediaTypes.length, sides: c.sides, sheetBack: c.sheetBack, marginsZero: c.marginsZero, identify: c.identifyActions }))
    expect(c.sides).toContain('two-sided-long-edge')
  })

  it('lists jobs', async () => {
    const done = await getJobs(host!, 'completed', 5)
    console.log(JSON.stringify(done.map((j) => ({ id: j.id, name: j.name, state: j.state, user: j.user, at: j.createdAt && new Date(j.createdAt).toISOString() }))))
    expect(Array.isArray(done)).toBe(true)
  })

  it('reads scanner capabilities and status', async () => {
    const c = await getScannerCapabilities(host!)
    const s = await getScannerStatus(host!)
    console.log(JSON.stringify({ platen: c.platen && { colors: c.platen.colorModes, dpi: c.platen.resolutions }, feeder: !!c.feeder, duplex: c.feederDuplex, status: s }))
    expect(c.platen).not.toBeNull()
  })
})
