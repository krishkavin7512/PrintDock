// Print-order check: 4 pages on 2 double-sided sheets. If PrintDock's output
// order is right, page 1 lies face up on top of the output tray with the big
// arrow pointing out of the printer (towards you); that arrowed top edge is
// also the edge that goes into the scanner's feeder first.
//   node scripts/test-order.mjs  ->  docs/test/PrintDock order test.pdf
import { mkdirSync, writeFileSync } from 'node:fs'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const W = 595.28, H = 841.89
const doc = await PDFDocument.create()
doc.setTitle('PrintDock order test')
const bold = await doc.embedFont(StandardFonts.HelveticaBold)
const regular = await doc.embedFont(StandardFonts.Helvetica)
const ink = rgb(0.08, 0.1, 0.12)
const accent = rgb(0.06, 0.36, 0.42)
const centre = (page, text, size, y, font = bold, color = ink) =>
  page.drawText(text, { x: (W - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color })

const notes = {
  1: ['This sheet should be on TOP of the output tray,', 'face up, with the arrow pointing OUT of the printer.', 'The arrowed edge goes into the scanner feeder first.'],
  2: ['Back of sheet 1.', 'Turn sheet 1 over like a book page:', 'this side should be upright too.'],
  3: ['Sheet 2, under sheet 1.'],
  4: ['Back of sheet 2.']
}

for (let n = 1; n <= 4; n++) {
  const page = doc.addPage([W, H])
  if (n === 1) {
    // Big arrow pointing at the top edge.
    page.drawSvgPath('M 0 0 L 90 120 L 40 120 L 40 260 L -40 260 L -40 120 L -90 120 Z', { x: W / 2, y: H - 30, color: accent })
    centre(page, 'TOP EDGE', 30, H - 330, bold, accent)
    centre(page, 'comes out of the printer first', 18, H - 360, regular, accent)
    centre(page, 'and goes into the feeder first', 18, H - 384, regular, accent)
  }
  centre(page, `PAGE ${n}`, 64, n === 1 ? H - 500 : H - 300)
  let y = n === 1 ? H - 560 : H - 360
  for (const line of notes[n]) { centre(page, line, 16, y, regular); y -= 26 }
  centre(page, `PrintDock order test - page ${n} of 4`, 11, 40, regular)
}

mkdirSync('docs/test', { recursive: true })
writeFileSync('docs/test/PrintDock order test.pdf', await doc.save())
console.log('docs/test/PrintDock order test.pdf: 4 pages, print double-sided (book) on 2 sheets')
