// Checks a scan of one of the test printouts by reading the searchable PDF's
// text layer page by page. Upside-down pages OCR as gibberish, so a label that
// can be read also means the page is the right way up.
//   node scripts/check-scan.mjs "<scan.pdf>"            test-sheets.mjs ("Side N of 10", blanks removed)
//   node scripts/check-scan.mjs "<scan.pdf>" --numbered  test-numbered.mjs ("Page N", 1 to 8)
import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const file = process.argv[2]
const numbered = process.argv.includes('--numbered')
if (!file) { console.error('Usage: node scripts/check-scan.mjs <scan.pdf> [--numbered]'); process.exit(2) }

const expected = numbered ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2, 3, 4, 5, 7, 8, 9]
const find = numbered
  ? (t) => { const m = /\bPage\s*(\d{1,2})\b/i.exec(t); return m ? Number(m[1]) : null }
  : (t) => { const m = /Side\s*(\d{1,2})\s*of\s*10/i.exec(t); return m ? Number(m[1]) : null }

const pdf = await getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 }).promise
let ok = pdf.numPages === expected.length
console.log(`${file}\n${pdf.numPages} pages in the scan, expected ${expected.length}: ${numbered ? 'pages' : 'sides'} ${expected.join(', ')}\n`)
for (let p = 1; p <= pdf.numPages; p++) {
  const text = (await (await pdf.getPage(p)).getTextContent()).items.map((i) => i.str).join(' ').replace(/\s+/g, ' ')
  const got = find(text)
  const want = expected[p - 1]
  const good = got === want
  if (!good) ok = false
  console.log(`page ${p}: ${got ? `${numbered ? 'page' : 'side'} ${got}` : `no label readable (${text.length} characters of text; upside down or blank?)`}${good ? '  OK' : `  EXPECTED ${want ?? 'nothing'}`}`)
}
console.log(ok ? '\nRESULT: PASS - every page present, in order, upright, blanks gone.' : '\nRESULT: FAIL - see the lines above.')
process.exit(ok ? 0 : 1)
