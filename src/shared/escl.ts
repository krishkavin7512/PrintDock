/** eSCL (AirScan) request builder and response parsers. */

export type ScanSource = 'Platen' | 'Feeder'
export type ScanColor = 'RGB24' | 'Grayscale8' | 'BlackAndWhite1'

export interface EsclScanRequest {
  source: ScanSource
  color: ScanColor
  dpi: number
  /** Region in 1/300 inch, from the top-left corner. */
  widthU: number
  heightU: number
  xOffsetU?: number
  yOffsetU?: number
  format: 'image/jpeg' | 'application/pdf'
  intent?: 'Document' | 'TextAndGraphic' | 'Photo' | 'Preview'
}

export interface EsclSourceCaps {
  maxWidthU: number
  maxHeightU: number
  minWidthU: number
  minHeightU: number
  colorModes: ScanColor[]
  resolutions: number[]
  formats: string[]
}

export interface EsclCapabilities {
  makeAndModel: string
  version: string
  platen: EsclSourceCaps | null
  feeder: EsclSourceCaps | null
  feederDuplex: boolean
  feederCapacity: number
}

export interface EsclStatus {
  state: string
  adfState: string | null
  adfLoaded: boolean
}

const xmlEscape = (s: string): string => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function buildScanSettings(r: EsclScanRequest): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<scan:ScanSettings xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm">
  <pwg:Version>2.6</pwg:Version>
  <scan:Intent>${xmlEscape(r.intent ?? 'Document')}</scan:Intent>
  <pwg:ScanRegions>
    <pwg:ScanRegion>
      <pwg:ContentRegionUnits>escl:ThreeHundredthsOfInches</pwg:ContentRegionUnits>
      <pwg:XOffset>${Math.round(r.xOffsetU ?? 0)}</pwg:XOffset>
      <pwg:YOffset>${Math.round(r.yOffsetU ?? 0)}</pwg:YOffset>
      <pwg:Width>${Math.round(r.widthU)}</pwg:Width>
      <pwg:Height>${Math.round(r.heightU)}</pwg:Height>
    </pwg:ScanRegion>
  </pwg:ScanRegions>
  <pwg:InputSource>${r.source}</pwg:InputSource>
  <scan:ColorMode>${r.color}</scan:ColorMode>
  <scan:XResolution>${r.dpi}</scan:XResolution>
  <scan:YResolution>${r.dpi}</scan:YResolution>
  <pwg:DocumentFormat>${r.format}</pwg:DocumentFormat>
  <scan:DocumentFormatExt>${r.format}</scan:DocumentFormatExt>
</scan:ScanSettings>
`
}

// Tags may carry attributes, e.g. <scan:ColorMode scan:default="true">RGB24</scan:ColorMode>.
const tagValues = (xml: string, tag: string): string[] =>
  [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => m[1].trim())

const tagValue = (xml: string, tag: string): string | null => tagValues(xml, tag)[0] ?? null

const block = (xml: string, tag: string): string | null => {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml)
  return m ? m[1] : null
}

function parseSourceCaps(xml: string | null): EsclSourceCaps | null {
  if (!xml) return null
  const num = (t: string, d: number): number => Number(tagValue(xml, t) ?? d)
  const res = tagValues(xml, 'scan:XResolution').map(Number).filter((n) => n > 0)
  return {
    maxWidthU: num('scan:MaxWidth', 2550),
    maxHeightU: num('scan:MaxHeight', 3508),
    minWidthU: num('scan:MinWidth', 16),
    minHeightU: num('scan:MinHeight', 16),
    colorModes: [...new Set(tagValues(xml, 'scan:ColorMode'))] as ScanColor[],
    resolutions: [...new Set(res)].sort((a, b) => a - b),
    formats: [...new Set([...tagValues(xml, 'pwg:DocumentFormat'), ...tagValues(xml, 'scan:DocumentFormatExt')])]
  }
}

export function parseCapabilities(xml: string): EsclCapabilities {
  const adf = block(xml, 'scan:Adf')
  return {
    makeAndModel: tagValue(xml, 'pwg:MakeAndModel') ?? 'Scanner',
    version: tagValue(xml, 'pwg:Version') ?? '2.0',
    platen: parseSourceCaps(block(xml, 'scan:Platen')),
    feeder: parseSourceCaps(adf ? (block(adf, 'scan:AdfSimplexInputCaps') ?? adf) : null),
    feederDuplex: !!(adf && /AdfDuplexInputCaps/.test(adf)),
    feederCapacity: Number((adf && tagValue(adf, 'scan:FeederCapacity')) ?? 0)
  }
}

export function parseStatus(xml: string): EsclStatus {
  const adfState = tagValue(xml, 'scan:AdfState')
  return {
    state: tagValue(xml, 'pwg:State') ?? 'Unknown',
    adfState,
    adfLoaded: adfState === 'ScannerAdfLoaded'
  }
}

/** Width/height in 1/300 inch for a paper size in millimetres. */
export const mmToU = (mm: number): number => Math.round((mm / 25.4) * 300)

export const SCAN_AREAS: { id: string; label: string; widthMm: number; heightMm: number }[] = [
  { id: 'a4', label: 'A4', widthMm: 210, heightMm: 297 },
  { id: 'letter', label: 'Letter', widthMm: 215.9, heightMm: 279.4 },
  { id: 'legal', label: 'Legal (feeder only)', widthMm: 215.9, heightMm: 355.6 },
  { id: 'a5', label: 'A5', widthMm: 148, heightMm: 210 },
  { id: 'photo4x6', label: '4 × 6 in photo', widthMm: 101.6, heightMm: 152.4 },
  { id: 'card', label: 'ID card', widthMm: 85.6, heightMm: 54 },
  { id: 'max', label: 'Whole glass', widthMm: 215.9, heightMm: 297 }
]
