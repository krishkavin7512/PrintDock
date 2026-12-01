// Builds the double-sided scan test: 5 sheets, 10 sides.
// Every printed side carries a big label ("Sheet 3 - back", "Side 6 of 10") so
// a scan of the printout can be checked page by page. Two sides are printed
// upside down on purpose and two backs are left blank.
//   node scripts/test-sheets.mjs  ->  docs/test/PrintDock scan test.pdf
import { mkdirSync, writeFileSync } from 'node:fs'
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib'

export const UPSIDE_DOWN = [4, 7] // side numbers printed upside down
export const BLANK = [6, 10] // sides left blank
const SIDES = 10
const W = 595.28, H = 841.89 // A4 in points

const doc = await PDFDocument.create()
doc.setTitle('PrintDock scan test')
const bold = await doc.embedFont(StandardFonts.HelveticaBold)
const regular = await doc.embedFont(StandardFonts.Helvetica)
const ink = rgb(0.08, 0.1, 0.12)
const accent = rgb(0.06, 0.36, 0.42)

const words = 'The quick brown fox jumps over the lazy dog while the printer feeds each sheet through the scanner. '
  + 'PrintDock reads this text to decide which way up the page is, so it needs a few full lines of ordinary sentences. '
  + 'If this paragraph appears upside down in the final scan, the orientation check did not work. '

for (let side = 1; side <= SIDES; side++) {
  const page = doc.addPage([W, H])
  if (BLANK.includes(side)) continue
  const sheet = Math.ceil(side / 2)
  const face = side % 2 ? 'FRONT' : 'BACK'
  // Arrow pointing to the top edge.
  page.drawSvgPath('M 0 0 L 22 34 L 11 34 L 11 70 L -11 70 L -11 34 L -22 34 Z', { x: W / 2, y: H - 40, color: accent, scale: 1 })
  page.drawText('TOP', { x: W / 2 + 32, y: H - 80, size: 18, font: bold, color: accent })
  page.drawText(`SHEET ${sheet} - ${face}`, { x: 60, y: H - 190, size: 46, font: bold, color: ink })
  page.drawText(`Side ${side} of ${SIDES}`, { x: 60, y: H - 240, size: 30, font: bold, color: accent })
  page.drawText(UPSIDE_DOWN.includes(side) ? 'This side was printed upside down on purpose.' : 'This side was printed the right way up.', { x: 60, y: H - 280, size: 14, font: regular, color: ink })
  let y = H - 330
  const lineWords = (words + words + words).split(' ')
  let line = ''
  for (const w of lineWords) {
    const next = line ? `${line} ${w}` : w
    if (regular.widthOfTextAtSize(next, 13) > W - 120) {
      page.drawText(line, { x: 60, y, size: 13, font: regular, color: ink })
      y -= 20
      line = w
      if (y < 120) break
    } else line = next
  }
  page.drawText(`PrintDock scan test - side ${side} of ${SIDES}`, { x: 60, y: 60, size: 12, font: regular, color: ink })
  if (UPSIDE_DOWN.includes(side)) page.setRotation(degrees(180))
}

mkdirSync('docs/test', { recursive: true })
writeFileSync('docs/test/PrintDock scan test.pdf', await doc.save())
console.log('docs/test/PrintDock scan test.pdf: 10 sides on 5 sheets; upside down:', UPSIDE_DOWN.join(', '), '; blank:', BLANK.join(', '))
