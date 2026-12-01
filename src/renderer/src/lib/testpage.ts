import type { PageSource } from './document'

/**
 * PrintDock's own test page, drawn straight onto the raster: ink swatches, a
 * grey ramp, hairlines, English and Tamil text, and (on the back of the
 * double-sided version) a check that duplex pages come out the right way up.
 */
export function testPages(model: string, doubleSided: boolean): PageSource[] {
  const pages = [page('front', model, doubleSided)]
  if (doubleSided) pages.push(page('back', model, true))
  return pages
}

const A4 = { w: 210, h: 297 }

function page(side: 'front' | 'back', model: string, doubleSided: boolean): PageSource {
  const draw = (ctx: CanvasRenderingContext2D, W: number, H: number, y0: number, rotated: boolean): void => {
    const s = W / A4.w // px per mm
    ctx.save()
    ctx.translate(0, -y0)
    if (rotated) { ctx.translate(W, H); ctx.rotate(Math.PI) }
    const mm = (v: number): number => v * s
    const text = (t: string, x: number, y: number, size: number, weight = 400, color = '#111', align: CanvasTextAlign = 'left'): void => {
      ctx.fillStyle = color
      ctx.textAlign = align
      ctx.font = `${weight} ${size * s * 0.3528}px "Segoe UI", "Nirmala UI", sans-serif`
      ctx.fillText(t, mm(x), mm(y))
    }

    // Frame 8 mm in from every edge.
    ctx.strokeStyle = '#111'
    ctx.lineWidth = mm(0.3)
    ctx.strokeRect(mm(8), mm(8), mm(A4.w - 16), mm(A4.h - 16))

    if (side === 'back') {
      text('BACK OF THE SHEET', 105, 60, 30, 700, '#111', 'center')
      text('Turn the sheet over like a page in a book.', 105, 80, 14, 400, '#333', 'center')
      text('If this text is the same way up as the front, double-sided printing is set up correctly.', 105, 90, 11, 400, '#333', 'center')
      // Arrow pointing to the top edge.
      ctx.fillStyle = '#0f6f7d'
      ctx.beginPath(); ctx.moveTo(mm(105), mm(115)); ctx.lineTo(mm(90), mm(140)); ctx.lineTo(mm(120), mm(140)); ctx.closePath(); ctx.fill()
      ctx.fillRect(mm(100), mm(140), mm(10), mm(40))
      text('Top of the page', 105, 192, 12, 600, '#0f6f7d', 'center')
      text(`PrintDock · ${new Date().toLocaleString()}`, 105, 285, 9, 400, '#666', 'center')
      ctx.restore()
      return
    }

    text('PrintDock test page', 16, 26, 26, 700)
    text(`${model} · ${new Date().toLocaleString()}${doubleSided ? ' · double-sided check' : ''}`, 16, 34, 10, 400, '#444')

    // Ink swatches: the four inks, then mixes.
    const sw: [string, string][] = [['#000000', 'Black'], ['#00a0e9', 'Cyan'], ['#e4007f', 'Magenta'], ['#fff100', 'Yellow'], ['#e60012', 'Red'], ['#009944', 'Green'], ['#1d2088', 'Blue'], ['#7f7f7f', 'Grey']]
    sw.forEach(([c, n], i) => {
      ctx.fillStyle = c
      ctx.fillRect(mm(16 + i * 22.5), mm(44), mm(20), mm(20))
      text(n, 16 + i * 22.5 + 10, 69, 8, 400, '#333', 'center')
    })

    // Grey ramp in 21 steps: missing steps mean clogged nozzles or an empty black tank.
    text('Grey ramp (every step should be visible)', 16, 82, 10, 600)
    for (let i = 0; i <= 20; i++) {
      const v = Math.round((i / 20) * 255)
      ctx.fillStyle = `rgb(${v},${v},${v})`
      ctx.fillRect(mm(16 + i * 8.5), mm(86), mm(8.5), mm(12))
    }
    ctx.strokeRect(mm(16), mm(86), mm(178.5), mm(12))

    // Colour gradients for banding.
    text('Colour gradients (look for stripes or gaps)', 16, 110, 10, 600)
    const grads: [string, string][] = [['#00a0e9', 'Cyan'], ['#e4007f', 'Magenta'], ['#fff100', 'Yellow']]
    grads.forEach(([c], i) => {
      const g = ctx.createLinearGradient(mm(16), 0, mm(194), 0)
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, c)
      ctx.fillStyle = g
      ctx.fillRect(mm(16), mm(114 + i * 10), mm(178), mm(8))
    })

    // Hairlines.
    text('Lines from 0.1 mm to 1 mm', 16, 154, 10, 600)
    ;[0.1, 0.2, 0.3, 0.5, 0.75, 1].forEach((w, i) => {
      ctx.strokeStyle = '#000'
      ctx.lineWidth = mm(w)
      ctx.beginPath(); ctx.moveTo(mm(16), mm(160 + i * 6)); ctx.lineTo(mm(150), mm(160 + i * 6)); ctx.stroke()
      text(`${w} mm`, 156, 161.5 + i * 6, 8, 400, '#333')
    })

    // Text sizes, English and Tamil.
    text('Text', 16, 206, 10, 600)
    ;[6, 8, 10, 12, 14].forEach((pt, i) => text(`${pt} pt  The quick brown fox jumps over the lazy dog 0123456789`, 16, 214 + i * 7, pt))
    ;[8, 12].forEach((pt, i) => text(`${pt} pt  அன்னை மொழியே! அழகான செந்தமிழே!`, 16, 254 + i * 8, pt))

    text('If a colour is missing or striped: Maintenance → Nozzle check, then Cleaning.', 16, 284, 9, 400, '#444')
    ctx.restore()
  }
  return {
    widthPt: (A4.w / 25.4) * 72,
    heightPt: (A4.h / 25.4) * 72,
    async draw(ctx, box, y0, rotated) { draw(ctx, box.W, box.H, y0, rotated) },
    async thumbnail(maxPx) {
      const s = maxPx / A4.h
      const c = document.createElement('canvas')
      c.width = Math.round(A4.w * s); c.height = Math.round(A4.h * s)
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
      draw(ctx, c.width, c.height, 0, false)
      return c.toDataURL('image/png')
    }
  }
}
