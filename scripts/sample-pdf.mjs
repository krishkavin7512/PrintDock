// Makes docs/sample/Photosynthesis notes.pdf, a neutral two-page document for README screenshots.
import { mkdirSync, writeFileSync } from 'node:fs'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const doc = await PDFDocument.create()
const font = await doc.embedFont(StandardFonts.Helvetica)
const bold = await doc.embedFont(StandardFonts.HelveticaBold)
const teal = rgb(0.06, 0.43, 0.49)

function wrap(text, size, width) {
  const words = text.split(' ')
  const lines = []
  let line = ''
  for (const w of words) {
    const t = line ? `${line} ${w}` : w
    if (font.widthOfTextAtSize(t, size) > width) { lines.push(line); line = w } else line = t
  }
  if (line) lines.push(line)
  return lines
}

const sections = [
  ['What is photosynthesis?', 'Photosynthesis is the process by which green plants use sunlight, water and carbon dioxide to make glucose and release oxygen. It takes place mainly in the leaves, inside tiny structures called chloroplasts.'],
  ['The equation', '6CO2 + 6H2O + light energy -> C6H12O6 + 6O2. Carbon dioxide enters through the stomata, water travels up from the roots through the xylem, and oxygen leaves as a by-product.'],
  ['Light-dependent reactions', 'These happen in the thylakoid membranes. Chlorophyll absorbs light, water is split, oxygen is released, and the energy is stored as ATP and NADPH.'],
  ['The Calvin cycle', 'In the stroma, the ATP and NADPH power the fixing of carbon dioxide into sugars. The enzyme RuBisCO does the first step and is the most abundant protein on Earth.'],
  ['Factors that affect the rate', 'Light intensity, carbon dioxide concentration and temperature all limit the rate. Whichever is in shortest supply is called the limiting factor.']
]

for (let p = 0; p < 2; p++) {
  const page = doc.addPage([595, 842])
  page.drawRectangle({ x: 0, y: 790, width: 595, height: 52, color: teal })
  page.drawText(p === 0 ? 'Biology notes: Photosynthesis' : 'Photosynthesis (continued)', { x: 48, y: 808, size: 20, font: bold, color: rgb(1, 1, 1) })
  let y = 750
  for (const [h, body] of sections.slice(p * 3, p * 3 + 3)) {
    page.drawText(h, { x: 48, y, size: 14, font: bold, color: teal })
    y -= 22
    for (const l of wrap(body, 11.5, 499)) { page.drawText(l, { x: 48, y, size: 11.5, font }); y -= 17 }
    y -= 18
  }
  if (p === 0) {
    // A simple leaf diagram.
    page.drawEllipse({ x: 297, y: 250, xScale: 150, yScale: 80, color: rgb(0.55, 0.78, 0.45) })
    page.drawLine({ start: { x: 150, y: 250 }, end: { x: 445, y: 250 }, thickness: 2, color: rgb(0.25, 0.5, 0.2) })
    for (let i = 0; i < 5; i++) page.drawLine({ start: { x: 200 + i * 50, y: 250 }, end: { x: 230 + i * 50, y: 300 - (i % 2) * 100 }, thickness: 1.2, color: rgb(0.25, 0.5, 0.2) })
    page.drawText('Sunlight', { x: 420, y: 380, size: 12, font: bold, color: rgb(0.85, 0.6, 0.05) })
    page.drawText('CO2 in, O2 out', { x: 90, y: 150, size: 12, font })
  }
  page.drawText(`Page ${p + 1} of 2`, { x: 48, y: 40, size: 9, font, color: rgb(0.4, 0.4, 0.4) })
}

mkdirSync('docs/sample', { recursive: true })
writeFileSync('docs/sample/Photosynthesis notes.pdf', await doc.save())
console.log('docs/sample/Photosynthesis notes.pdf written')
