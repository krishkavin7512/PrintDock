import { describe, expect, it } from 'vitest'
import { buildScanSettings, parseCapabilities, parseStatus, mmToU } from '@shared/escl'
import { parseMediaKeyword, pageGeometry, mediaLabel } from '@shared/media'
import { expandPattern, parsePageRange } from '@shared/defaults'
import { parseReasons } from '@shared/reasons'

describe('media names', () => {
  it('parses metric and imperial keywords', () => {
    expect(parseMediaKeyword('iso_a4_210x297mm')).toMatchObject({ widthMm: 210, heightMm: 297, label: 'A4' })
    expect(parseMediaKeyword('na_letter_8.5x11in')).toMatchObject({ widthMm: 215.9, heightMm: 279.4, label: 'Letter' })
    expect(parseMediaKeyword('custom_max_216x1200mm')?.heightMm).toBe(1200)
  })

  it('computes A4 at 600 dpi', () => {
    expect(pageGeometry({ widthMm: 210, heightMm: 297 }, 600)).toMatchObject({ widthPx: 4961, heightPx: 7016, widthPt: 595, heightPt: 842, widthHmm: 21000 })
  })

  it('labels photo sizes', () => {
    expect(mediaLabel('na_index-4x6_4x6in')).toBe('4 × 6 in photo')
  })
})

describe('eSCL', () => {
  it('builds scan settings for the feeder', () => {
    const xml = buildScanSettings({ source: 'Feeder', color: 'Grayscale8', dpi: 200, widthU: mmToU(210), heightU: mmToU(297), format: 'image/jpeg' })
    expect(xml).toContain('<pwg:InputSource>Feeder</pwg:InputSource>')
    expect(xml).toContain('<pwg:Width>2480</pwg:Width>')
    expect(xml).toContain('<pwg:Height>3508</pwg:Height>')
    expect(xml).toContain('<scan:XResolution>200</scan:XResolution>')
  })

  it('parses capabilities with platen and feeder', () => {
    const caps = parseCapabilities(`<scan:ScannerCapabilities><pwg:Version>2.63</pwg:Version><pwg:MakeAndModel>Canon G4080 series</pwg:MakeAndModel>
      <scan:Platen><scan:PlatenInputCaps><scan:MaxWidth>2550</scan:MaxWidth><scan:MaxHeight>3508</scan:MaxHeight>
      <scan:SettingProfiles><scan:SettingProfile><scan:ColorModes><scan:ColorMode>RGB24</scan:ColorMode><scan:ColorMode>Grayscale8</scan:ColorMode></scan:ColorModes>
      <scan:DocumentFormats><pwg:DocumentFormat>image/jpeg</pwg:DocumentFormat><pwg:DocumentFormat>application/pdf</pwg:DocumentFormat></scan:DocumentFormats>
      <scan:SupportedResolutions><scan:DiscreteResolutions><scan:DiscreteResolution><scan:XResolution>300</scan:XResolution></scan:DiscreteResolution>
      <scan:DiscreteResolution><scan:XResolution>75</scan:XResolution></scan:DiscreteResolution></scan:DiscreteResolutions></scan:SupportedResolutions>
      </scan:SettingProfile></scan:SettingProfiles></scan:PlatenInputCaps></scan:Platen>
      <scan:Adf><scan:AdfSimplexInputCaps><scan:MaxHeight>4200</scan:MaxHeight></scan:AdfSimplexInputCaps><scan:FeederCapacity>35</scan:FeederCapacity></scan:Adf></scan:ScannerCapabilities>`)
    expect(caps.makeAndModel).toBe('Canon G4080 series')
    expect(caps.platen?.colorModes).toEqual(['RGB24', 'Grayscale8'])
    expect(caps.platen?.resolutions).toEqual([75, 300])
    expect(caps.feeder?.maxHeightU).toBe(4200)
    expect(caps.feederDuplex).toBe(false)
    expect(caps.feederCapacity).toBe(35)
  })

  it('reads values from tags that carry attributes (Canon marks defaults this way)', () => {
    const caps = parseCapabilities(`<scan:Platen><scan:ColorModes><scan:ColorMode>Grayscale8</scan:ColorMode><scan:ColorMode scan:default="true">RGB24</scan:ColorMode></scan:ColorModes>
      <scan:XResolution>200</scan:XResolution><scan:XResolution scan:default="true">300</scan:XResolution></scan:Platen>`)
    expect(caps.platen?.colorModes).toEqual(['Grayscale8', 'RGB24'])
    expect(caps.platen?.resolutions).toEqual([200, 300])
  })

  it('detects paper in the feeder', () => {
    expect(parseStatus('<pwg:State>Idle</pwg:State><scan:AdfState>ScannerAdfLoaded</scan:AdfState>')).toEqual({ state: 'Idle', adfState: 'ScannerAdfLoaded', adfLoaded: true })
  })
})

describe('helpers', () => {
  it('expands file name patterns and strips illegal characters', () => {
    const at = new Date(2026, 11, 1, 9, 5, 7)
    expect(expandPattern('{name} {date} {time}', { name: 'Fees: receipt', at })).toBe('Fees- receipt 2026-12-01 09.05.07')
  })

  it('parses page ranges', () => {
    expect(parsePageRange('', 3)).toEqual([0, 1, 2])
    expect(parsePageRange('1-3, 5, 8-', 9)).toEqual([0, 1, 2, 4, 7, 8])
    expect(() => parsePageRange('abc', 3)).toThrow()
  })

  it('turns state reasons into plain messages', () => {
    const r = parseReasons(['none', 'media-empty-error', 'marker-supply-low-warning'])
    expect(r.map((x) => [x.keyword, x.severity])).toEqual([['media-empty', 'error'], ['marker-supply-low', 'warning']])
    expect(r[0].message).toMatch(/Out of paper/)
  })
})
