// Second scan test: an 8-page document with ordinary page numbers ("Page 3"),
// printed double-sided on 5 sheets where two sheets are single-sided, so their
// backs are blank:
//   sheet 1: page 1 / page 2      sheet 2: page 3 / blank     sheet 3: page 4 / page 5
//   sheet 4: page 6 / blank       sheet 5: page 7 / page 8
//   node scripts/test-numbered.mjs  ->  docs/test/PrintDock numbered test.pdf
import { mkdirSync, writeFileSync } from 'node:fs'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const W = 595.28, H = 841.89
const layout = [1, 2, 3, null, 4, 5, 6, null, 7, 8] // null = blank side

const doc = await PDFDocument.create()
doc.setTitle('PrintDock numbered test')
const bold = await doc.embedFont(StandardFonts.HelveticaBold)
const regular = await doc.embedFont(StandardFonts.Helvetica)
const ink = rgb(0.08, 0.1, 0.12)

const topics = [
  ['Rainfall in Chennai', 'The north-east monsoon brings most of the city\'s rain between October and December. Reservoirs such as Chembarambakkam and Puzhal fill during these weeks and supply water for the rest of the year.'],
  ['How an ink tank printer works', 'Instead of cartridges, the printer is fed from refillable tanks. Ink travels through tubes to the print head, which fires tiny droplets onto the paper as it moves across each line.'],
  ['Photosynthesis', 'Green plants use sunlight to turn carbon dioxide and water into glucose and oxygen. The reaction happens in the chloroplasts, where chlorophyll absorbs mostly red and blue light.'],
  ['The Kaveri river', 'Rising in the Western Ghats, the river flows east across Karnataka and Tamil Nadu before reaching the Bay of Bengal. Its delta has been farmed for more than two thousand years.'],
  ['Binary numbers', 'Computers store everything as ones and zeros. Each extra binary digit doubles the number of values that can be represented, so eight bits can hold 256 different values.'],
  ['Saving electricity', 'Switching devices off at the wall, using LED bulbs and setting the air conditioner to 26 degrees can cut a household bill noticeably over a summer.'],
  ['Scanning tips', 'Remove staples and paper clips, fan the stack so the sheets do not stick together, and keep the feeder guides close to the edges of the paper.'],
  ['The end of the test', 'If this is the last page of the scan and the pages before it read one to seven in order, the double-sided scan, ordering and blank-page handling all worked.']
]

function wrap(text, size, width) {
  const lines = []
  let line = ''
  for (const w of text.split(' ')) {
    const next = line ? `${line} ${w}` : w
    if (regular.widthOfTextAtSize(next, size) > width) { lines.push(line); line = w } else line = next
  }
  if (line) lines.push(line)
  return lines
}

for (const n of layout) {
  const page = doc.addPage([W, H])
  if (n === null) continue
  const [title, body] = topics[n - 1]
  page.drawText('PrintDock numbered test', { x: 60, y: H - 50, size: 10, font: regular, color: ink })
  page.drawText(title, { x: 60, y: H - 120, size: 26, font: bold, color: ink })
  let y = H - 170
  // Different amounts of text on each page, so no two pages look alike.
  for (let r = 0; r < 2 + n; r++) {
    for (const line of wrap(body, 12.5, W - 120)) { page.drawText(line, { x: 60, y, size: 12.5, font: regular, color: ink }); y -= 19 }
    y -= 12
    if (y < 140) break
  }
  if (n % 2 === 0) page.drawRectangle({ x: 60, y: Math.max(110, y - 90), width: 200 + n * 20, height: 70, borderColor: ink, borderWidth: 1.5 })
  const label = `Page ${n}`
  page.drawText(label, { x: (W - regular.widthOfTextAtSize(label, 12)) / 2, y: 40, size: 12, font: regular, color: ink })
}

mkdirSync('docs/test', { recursive: true })
writeFileSync('docs/test/PrintDock numbered test.pdf', await doc.save())
console.log('docs/test/PrintDock numbered test.pdf: 8 pages on 5 sheets, sheets 2 and 4 single-sided')
