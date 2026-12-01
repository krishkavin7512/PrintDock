// Draws PrintDock's app and tray icons as PNGs with signed-distance shapes (anti-aliased, no image tools needed).
import { mkdirSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]

// Shapes in a 0..1 unit square.
const roundRect = (x, y, w, h, r) => (px, py) => {
  const cx = x + w / 2, cy = y + h / 2
  const qx = Math.abs(px - cx) - (w / 2 - r)
  const qy = Math.abs(py - cy) - (h / 2 - r)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}
const circle = (x, y, r) => (px, py) => Math.hypot(px - x, py - y) - r

function render(size, layers) {
  const png = new PNG({ width: size, height: size })
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0
      const px = (i + 0.5) / size, py = (j + 0.5) / size
      for (const L of layers) {
        const d = L.shape(px, py) * size // distance in pixels
        const cov = Math.min(1, Math.max(0, 0.5 - d)) * (L.alpha ?? 1)
        if (cov <= 0) continue
        const [lr, lg, lb] = hex(L.color)
        r = lr * cov + r * (1 - cov)
        g = lg * cov + g * (1 - cov)
        b = lb * cov + b * (1 - cov)
        a = cov + a * (1 - cov)
      }
      const o = (j * size + i) * 4
      // Colours above are premultiplied by coverage; un-premultiply for PNG.
      png.data[o] = a ? Math.round(r / a) : 0
      png.data[o + 1] = a ? Math.round(g / a) : 0
      png.data[o + 2] = a ? Math.round(b / a) : 0
      png.data[o + 3] = Math.round(a * 255)
    }
  }
  return PNG.sync.write(png)
}

const tile = (bg) => ({ shape: roundRect(0.03, 0.03, 0.94, 0.94, 0.22), color: bg })
const glyph = (paper = '#f7f4ec', body = '#d9e3e6', inks = ['#1b1f22', '#11b5d6', '#e2338f', '#f5c33b']) => [
  // paper sheet rising out of the printer
  { shape: roundRect(0.27, 0.15, 0.46, 0.46, 0.035), color: paper },
  // ink dots on the sheet: K C M Y
  ...inks.map((c, k) => ({ shape: circle(0.36 + k * 0.093, 0.3, 0.034), color: c })),
  { shape: roundRect(0.34, 0.41, 0.32, 0.035, 0.017), color: '#c9cfd1' },
  { shape: roundRect(0.34, 0.48, 0.22, 0.035, 0.017), color: '#c9cfd1' },
  // printer body (the dock)
  { shape: roundRect(0.16, 0.52, 0.68, 0.27, 0.07), color: body },
  { shape: roundRect(0.24, 0.6, 0.52, 0.05, 0.025), color: '#103a44' },
  { shape: circle(0.73, 0.71, 0.028), color: '#2fd18a' }
]

mkdirSync('build/tray', { recursive: true })
const app = [tile('#103a44'), ...glyph()]
writeFileSync('build/icon.png', render(512, app))
writeFileSync('src/renderer/src/assets/icon.png', render(128, app))

// Windows icon with every size the taskbar, title bar, Start menu and Explorer ask for.
// Each entry is a PNG, which Windows has read inside .ico files since Vista.
const icoSizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
const pngs = icoSizes.map((s) => render(s, app))
const header = Buffer.alloc(6 + 16 * pngs.length)
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4)
let offset = header.length
pngs.forEach((png, i) => {
  const e = 6 + i * 16, s = icoSizes[i]
  header.writeUInt8(s >= 256 ? 0 : s, e); header.writeUInt8(s >= 256 ? 0 : s, e + 1)
  header.writeUInt8(0, e + 2); header.writeUInt8(0, e + 3)
  header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6)
  header.writeUInt32LE(png.length, e + 8); header.writeUInt32LE(offset, e + 12)
  offset += png.length
})
writeFileSync('build/icon.ico', Buffer.concat([header, ...pngs]))

const tray = (bg, dot) => [tile(bg), ...glyph(), ...(dot ? [{ shape: circle(0.8, 0.2, 0.17), color: '#ffffff' }, { shape: circle(0.8, 0.2, 0.13), color: dot }] : [])]
for (const [name, bg, dot] of [['tray', '#103a44'], ['tray-offline', '#5b6670'], ['tray-alert', '#103a44', '#f08a24']]) {
  writeFileSync(`build/tray/${name}.png`, render(32, tray(bg, dot)))
  writeFileSync(`build/tray/${name}@2x.png`, render(64, tray(bg, dot)))
}
console.log('icons written to build/ and src/renderer/src/assets/')
