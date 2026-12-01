// Checks a scan of the double-sided test sheets (scripts/test-sheets.mjs).
// Reads the searchable PDF's text layer page by page, finds each "Side N of 10"
// label and reports whether the pages came out complete, in order, the right way
// up (upside-down pages OCR as gibberish, so their label isn't found) and with the
// blank backs removed.
//   node scripts/check-scan.mjs "<path to scanned PDF>"
import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const BLANK = [6, 10]
const expected = Array.from({ length: 10 }, (_, i) => i + 1).filter((s) => !BLANK.includes(s))

const file = process.argv[2]
if (!file) { console.error('Usage: node scripts/check-scan.mjs <scan.pdf>'); process.exit(2) }
const pdf = await getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 }).promise

const found = []
for (let p = 1; p <= pdf.numPages; p++) {
  const page = await pdf.getPage(p)
  const text = (await page.getTextContent()).items.map((i) => i.str).join(' ').replace(/\s+/g, ' ')
  const side = /Side\s*(\d{1,2})\s*of\s*10/i.exec(text)?.[1]
  const sheet = /SHEET\s*(\d)\s*[-–]?\s*(FRONT|BACK)/i.exec(text)
  found.push({ page: p, side: side ? Number(side) : null, label: sheet ? `sheet ${sheet[1]} ${sheet[2].toLowerCase()}` : null, chars: text.length })
}

let ok = true
console.log(`${file}\n${pdf.numPages} pages in the scan, expected ${expected.length} (sides ${expected.join(', ')}; blank sides ${BLANK.join(' and ')} removed)\n`)
for (const f of found) {
  const want = expected[f.page - 1]
  const good = f.side === want
  if (!good) ok = false
  console.log(`page ${f.page}: ${f.side ? `side ${f.side}${f.label ? ` (${f.label})` : ''}` : `no label readable (${f.chars} characters of text; upside down or blank?)`}${good ? '  OK' : `  EXPECTED side ${want ?? '(none)'}`}`)
}
if (pdf.numPages !== expected.length) { ok = false; console.log(`\nPage count: ${pdf.numPages}, expected ${expected.length}`) }
console.log(ok ? '\nRESULT: PASS - every side present, in order, upright, blanks removed.' : '\nRESULT: FAIL - see the lines above.')
process.exit(ok ? 0 : 1)
