/** Paper sizes and types, translated from PWG self-describing media names. */

export interface MediaSize {
  keyword: string
  label: string
  widthMm: number
  heightMm: number
}

/** "iso_a4_210x297mm" -> 210 x 297 mm; "na_letter_8.5x11in" -> 215.9 x 279.4 mm. */
export function parseMediaKeyword(keyword: string): MediaSize | null {
  const m = /_(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)(mm|in)$/.exec(keyword)
  if (!m) return null
  const f = m[3] === 'in' ? 25.4 : 1
  const w = Number(m[1]) * f
  const h = Number(m[2]) * f
  return { keyword, label: mediaLabel(keyword), widthMm: round1(w), heightMm: round1(h) }
}

const round1 = (n: number): number => Math.round(n * 10) / 10

const FRIENDLY: Record<string, string> = {
  iso_a4_210x297mm: 'A4',
  iso_a5_148x210mm: 'A5',
  iso_a6_105x148mm: 'A6',
  jis_b5_182x257mm: 'B5',
  na_letter_8: 'Letter',
  na_legal_8: 'Legal',
  na_executive_7: 'Executive',
  'na_index-4x6_4x6in': '4 × 6 in photo',
  na_5x7_5x7in: '5 × 7 in photo',
  'na_govt-letter_8x10in': '8 × 10 in',
  'oe_photo-l_3.5x5in': '3.5 × 5 in (L)',
  'oe_square-photo_5x5in': 'Square 5 × 5 in',
  'om_square-photo_89x89mm': 'Square 89 mm',
  'om_business-card_55x91mm': 'Business card',
  'na_number-10_4.125x9.5in': 'Envelope #10',
  iso_dl_110x220mm: 'Envelope DL',
  iso_c5_162x229mm: 'Envelope C5',
  'na_oficio_8.5x13.4in': 'Oficio',
  na_foolscap_8: 'Foolscap',
  'om_fs_215x345mm': 'Folio (215 × 345)',
  jpn_hagaki_100x148mm: 'Hagaki',
  'oe_7x10_7x10in': '7 × 10 in'
}

export function mediaLabel(keyword: string): string {
  if (FRIENDLY[keyword]) return FRIENDLY[keyword]
  const prefix = Object.keys(FRIENDLY).find((k) => keyword.startsWith(k))
  if (prefix) return FRIENDLY[prefix]
  const p = /_(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)(mm|in)$/.exec(keyword)
  return p ? `${p[1]} × ${p[2]} ${p[3]}` : keyword
}

/** Canon's vendor media-type keywords, in plain words. */
export const MEDIA_TYPE_LABELS: Record<string, string> = {
  stationery: 'Plain paper',
  auto: 'Automatic',
  photographic: 'Photo paper',
  envelope: 'Envelope',
  'com.canon-mtgr': 'Photo Paper Plus Glossy II',
  'com.canon-mtglossy': 'Glossy Photo Paper',
  'com.canon-mtluster': 'Photo Paper Pro Luster',
  'com.canon-mtsemisuper': 'Photo Paper Plus Semi-gloss',
  'com.canon-mtmat': 'Matte Photo Paper',
  'com.canon-mthires': 'High Resolution Paper',
  'com.canon-mtinkjet': 'Inkjet-compatible paper',
  'com.canon-mtinkjeta': 'Inkjet-compatible paper (A)',
  'com.canon-mtcardstock': 'Card stock',
  'com.canon-mtgreeting': 'Greeting card',
  'com.canon-mttshirt': 'T-shirt transfer',
  'com.canon-mthagaki': 'Hagaki',
  'com.canon-mthagakia': 'Hagaki (A)',
  'com.canon-mthagakiglossy': 'Hagaki glossy',
  'com.canon-mthagakiglossya': 'Hagaki glossy (A)',
  'com.canon-0781': 'Other photo paper'
}

export const mediaTypeLabel = (k: string): string => MEDIA_TYPE_LABELS[k] ?? k

/** Points (1/72 in) and device pixels for a page at a given resolution. */
export function pageGeometry(size: { widthMm: number; heightMm: number }, dpi: number) {
  const wIn = size.widthMm / 25.4
  const hIn = size.heightMm / 25.4
  return {
    widthPt: Math.round(wIn * 72),
    heightPt: Math.round(hIn * 72),
    widthPx: Math.round(wIn * dpi),
    heightPx: Math.round(hIn * dpi),
    /** IPP media-size uses hundredths of a millimetre. */
    widthHmm: Math.round(size.widthMm * 100),
    heightHmm: Math.round(size.heightMm * 100)
  }
}

/** Photo layouts for the Print screen. Sizes in millimetres. */
export interface PhotoLayout {
  id: string
  label: string
  media: string
  cellWmm: number
  cellHmm: number
  gapMm: number
  borderless: boolean
  note: string
}

export const PHOTO_LAYOUTS: PhotoLayout[] = [
  { id: 'passport-in', label: 'Indian passport (51 × 51 mm)', media: 'na_index-4x6_4x6in', cellWmm: 51, cellHmm: 51, gapMm: 2, borderless: false, note: '2 × 2 inch, as the Passport Seva form asks' },
  { id: 'visa', label: 'Visa / ID (35 × 45 mm)', media: 'na_index-4x6_4x6in', cellWmm: 35, cellHmm: 45, gapMm: 2, borderless: false, note: 'Common size for visas, exam forms and ID cards' },
  { id: 'stamp', label: 'Stamp size (25 × 30 mm)', media: 'iso_a4_210x297mm', cellWmm: 25, cellHmm: 30, gapMm: 3, borderless: false, note: 'For application forms; a full A4 sheet' },
  { id: 'full-4x6', label: 'One photo, 4 × 6 in borderless', media: 'na_index-4x6_4x6in', cellWmm: 101.6, cellHmm: 152.4, gapMm: 0, borderless: true, note: 'Edge-to-edge on 4 × 6 photo paper' },
  { id: 'two-a4', label: 'Two per A4 (5 × 7 in)', media: 'iso_a4_210x297mm', cellWmm: 127, cellHmm: 178, gapMm: 6, borderless: false, note: '' },
  { id: 'contact', label: 'Contact sheet (A4)', media: 'iso_a4_210x297mm', cellWmm: 60, cellHmm: 45, gapMm: 4, borderless: false, note: 'Many small thumbnails on one page' }
]
