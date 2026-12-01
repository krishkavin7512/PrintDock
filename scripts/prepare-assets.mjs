// Copies pdf.js fonts/cmaps/decoders into the renderer's public folder and
// fetches the Tesseract language files (English + Tamil) once.
import { cpSync, existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs'

const pub = 'src/renderer/public/pdfjs'
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const src = `node_modules/pdfjs-dist/${dir}`
  if (existsSync(src)) cpSync(src, `${pub}/${dir}`, { recursive: true })
}
console.log('pdf.js assets copied')

// Models from the official Tesseract repositories (Apache-2.0): fast LSTM models
// for English and Tamil text, and the legacy OSD model that detects upside-down pages.
const models = [
  ['eng', 'tessdata_fast'],
  ['tam', 'tessdata_fast'],
  ['osd', 'tessdata']
]
mkdirSync('resources/tessdata', { recursive: true })
for (const [l, repo] of models) {
  const out = `resources/tessdata/${l}.traineddata`
  if (existsSync(out) && statSync(out).size > 100000) continue
  const url = `https://github.com/tesseract-ocr/${repo}/raw/main/${l}.traineddata`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Could not download ${url}: HTTP ${res.status}`)
  writeFileSync(out, Buffer.from(await res.arrayBuffer()))
  console.log(`downloaded ${l}.traineddata (${(statSync(out).size / 1e6).toFixed(1)} MB)`)
}
