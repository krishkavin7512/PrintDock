import { useEffect, useMemo, useRef, useState } from 'react'
import { Clock, FilePlus2, FileText, ImageIcon, Loader2, Minus, Plus, Printer, Save, Trash2, X } from 'lucide-react'
import { DEFAULT_PRINT_OPTIONS, parsePageRange } from '@shared/defaults'
import { MEDIA_TYPE_LABELS, mediaLabel, mediaTypeLabel, parseMediaKeyword, PHOTO_LAYOUTS } from '@shared/media'
import type { PrintOptions, PrintPreset } from '@shared/types'
import type { PrintProgressEvent } from '../../../preload/api'
import { estimatePrint, formatDuration, type Estimate } from '@shared/estimate'
import { cleanError, useApp } from '../state'
import { Field, Seg, Toggle } from '../components'
import { loadImage, loadPdf, placeContent, type LoadedDoc, type PageSource } from '../lib/document'
import { planFaces, printShape, runPrint } from '../lib/printing'
import { refreshTimings, useTimings } from '../lib/timings'
import { DuplexPreview, SidesPicker } from '../animations'
import { Viewer, type ViewerItem } from '../Viewer'

const NO_PAGES: PageSource[] = []

/** Jobs that have left this PC and are printing, followed until the printer says they're done. */
interface Tracking { jobIds: number[]; done: number[]; started: number; estimate: number; state: string }
import { cellsPerPage, layoutPages } from '../lib/layouts'

export function Print(): React.JSX.Element {
  const { caps, status, settings, saveSettings, toast, pendingFiles, takePendingFiles } = useApp()
  const [docs, setDocs] = useState<LoadedDoc[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [thumbs, setThumbs] = useState<Record<string, string[]>>({})
  const [opts, setOpts] = useState<PrintOptions>({ ...DEFAULT_PRINT_OPTIONS })
  const [presetId, setPresetId] = useState<string | null>('everyday')
  const [layoutId, setLayoutId] = useState<string>('none')
  const [layoutPagesState, setLayoutPagesState] = useState<PageSource[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [over, setOver] = useState(false)
  const [job, setJob] = useState<{ stage: string; page: number; total: number; sent?: number; size?: number } | null>(null)
  const abort = useRef<AbortController | null>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const timings = useTimings()
  const [faceThumbs, setFaceThumbs] = useState<(string | null)[]>([])
  const [viewing, setViewing] = useState<number | null>(null)
  const [tracking, setTracking] = useState<Tracking | null>(null)
  const [now, setNow] = useState(Date.now())

  const doc = docs.find((d) => d.id === active) ?? docs[0]
  const allImages = docs.length > 0 && docs.every((d) => d.kind === 'image')
  const layout = PHOTO_LAYOUTS.find((l) => l.id === layoutId)
  const set = <K extends keyof PrintOptions>(k: K, v: PrintOptions[K]): void => { setOpts((o) => ({ ...o, [k]: v })); setPresetId(null) }

  // Start with the paper that's actually loaded.
  useEffect(() => {
    if (status?.mediaReady[0] && opts.media === DEFAULT_PRINT_OPTIONS.media) setOpts((o) => ({ ...o, media: status.mediaReady[0] }))
  }, [status?.mediaReady[0]])

  // Files handed over from the tray, "Open with", or Jobs > Reprint.
  useEffect(() => {
    if (pendingFiles.length) void addPaths(takePendingFiles())
  }, [pendingFiles])

  async function addOpened(files: Awaited<ReturnType<typeof window.printdock.openFiles>>): Promise<void> {
    setLoading(true)
    try {
      for (const f of files) {
        try {
          let d: LoadedDoc | null = null
          if (f.kind === 'pdf' && f.bytes) d = await loadPdf(f.bytes, f.name, f.path)
          else if (f.kind === 'image' && f.bytes) d = await loadImage(f.bytes, f.name, f.path)
          else if (f.kind === 'office') {
            toast(`Converting ${f.name} with Microsoft Office…`)
            d = await loadPdf(await window.printdock.convertOffice(f.path), f.name, f.path)
          } else { toast(`${f.name}: PrintDock can print PDFs, images and Office files`, 'crit'); continue }
          const loaded = d
          setDocs((ds) => [...ds, loaded])
          setActive(loaded.id)
          void Promise.all(loaded.pages.slice(0, 60).map((p) => p.thumbnail(220))).then((t) => setThumbs((x) => ({ ...x, [loaded.id]: t })))
        } catch (e) {
          toast(`${f.name}: ${cleanError(e)}`, 'crit')
        }
      }
    } finally {
      setLoading(false)
    }
  }
  const addPaths = async (paths: string[]): Promise<void> => addOpened(await window.printdock.openFiles(paths))

  function applyPreset(p: PrintPreset): void {
    setOpts({ ...p.options, pageRange: opts.pageRange, copies: opts.copies })
    setPresetId(p.id)
  }

  // Photo layouts turn all the images into composed sheets.
  useEffect(() => {
    let cancel = false
    if (!layout || !allImages) { setLayoutPagesState(null); return }
    const paper = parseMediaKeyword(layout.media)!
    void Promise.all(docs.map((d) => createImageBitmap(new Blob([d.bytes.slice()]), { imageOrientation: 'from-image' }))).then((bitmaps) => {
      if (cancel) return
      setLayoutPagesState(layoutPages(bitmaps, layout, paper))
      setOpts((o) => ({ ...o, media: layout.media, borderless: layout.borderless, fit: 'fit', mediaType: o.mediaType === 'stationery' ? 'com.canon-mtgr' : o.mediaType, quality: 5 }))
    })
    return () => { cancel = true }
  }, [layoutId, docs, allImages])

  // Must keep the same identity between renders: effects below depend on it.
  const sources: PageSource[] = useMemo(() => layoutPagesState ?? doc?.pages ?? NO_PAGES, [layoutPagesState, doc])
  const faces = useMemo(() => {
    try { return planFaces(sources.length, opts) } catch { return null }
  }, [sources.length, opts])
  const rangeError = faces === null
  const sheets = faces ? Math.ceil(faces.length / (opts.sides === 'one-sided' ? 1 : 2)) : 0

  // Thumbnails of the first printed faces, for the "how it comes out" animation.
  useEffect(() => {
    let live = true
    const first = (faces ?? []).slice(0, 6)
    const docThumbs = layoutPagesState ? null : thumbs[doc?.id ?? '']
    void Promise.all(first.map((f) => {
      if (f === null) return Promise.resolve(null)
      if (docThumbs?.[f]) return Promise.resolve(docThumbs[f])
      return sources[f] ? sources[f].thumbnail(240).catch(() => null) : Promise.resolve(null)
    })).then((t) => {
      // Only update when something changed, so this can never feed back into another render.
      if (live) setFaceThumbs((cur) => (cur.length === t.length && cur.every((x, i) => x === t[i]) ? cur : t))
    })
    return () => { live = false }
  }, [faces, sources, thumbs, doc?.id, layoutPagesState])

  // Time estimate for everything that will be sent, corrected by this PC's past jobs.
  const ppm = status?.pagesPerMinute || 9
  const ppmColor = status?.pagesPerMinuteColor || 4
  const estimate: Estimate | null = useMemo(() => {
    const counts = layoutPagesState ? [layoutPagesState.length] : docs.map((d) => d.pages.length)
    let seconds = 0, learnedFrom = 0
    for (const c of counts) {
      const shape = printShape(c, opts)
      if (!shape) return null
      const e = estimatePrint(shape, timings, { ppm, ppmColor })
      seconds += e.seconds
      learnedFrom = Math.max(learnedFrom, e.learnedFrom)
    }
    return counts.length ? { seconds, learnedFrom } : null
  }, [docs, layoutPagesState, opts, timings, ppm, ppmColor])

  // Follow sent jobs until the printer finishes them, even while you're on another tab.
  useEffect(() => window.printdock.on('print-progress', (p: PrintProgressEvent) => {
    if (p.jobId == null) return
    setTracking((t) => {
      if (!t || !t.jobIds.includes(p.jobId!)) return t
      if (p.phase === 'done' || p.phase === 'canceled' || p.phase === 'error') {
        const done = t.done.includes(p.jobId!) ? t.done : [...t.done, p.jobId!]
        if (done.length === t.jobIds.length) {
          refreshTimings()
          return null
        }
        return { ...t, done }
      }
      return { ...t, state: p.phase === 'printing' ? 'Printing' : 'Waiting in the printer queue' }
    })
  }), [])
  useEffect(() => {
    if (!tracking && !job) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [tracking, job])

  const viewerItems = useMemo<ViewerItem[]>(() => sources.map((src, i) => ({
    key: `${doc?.id ?? 'layout'}-${i}`,
    label: layoutPagesState ? `Sheet ${i + 1}` : `Page ${i + 1}`,
    load: () => src.thumbnail(2000)
  })), [sources, doc?.id, layoutPagesState])

  // Draw a small preview of the first face with the current options.
  useEffect(() => {
    const c = preview.current
    const first = faces?.find((f) => f !== null)
    const src = first !== undefined && first !== null ? sources[first] : null
    const size = parseMediaKeyword(opts.media)
    if (!c || !size) return
    const W = 300, dpi = W / (size.widthMm / 25.4), H = Math.round((size.heightMm / 25.4) * dpi)
    c.width = W; c.height = H
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H)
    if (!src) return
    const box = placeContent(src, W, H, dpi, opts.borderless ? 'fill' : opts.fit, opts.orientation)
    if (opts.color === 'monochrome') ctx.filter = 'grayscale(1)'
    void src.draw(ctx, box, 0, false).then(() => { ctx.filter = 'none' })
  }, [sources, faces, opts.media, opts.fit, opts.orientation, opts.borderless, opts.color])

  async function printAll(): Promise<void> {
    if (!caps || !docs.length) return
    abort.current = new AbortController()
    const off = window.printdock.on('print-progress', (p: PrintProgressEvent) => {
      if (p.phase === 'sending' && p.total) setJob((j) => (j ? { ...j, stage: 'Sending to printer', sent: p.sent, size: p.total } : j))
    })
    try {
      const batches = layoutPagesState
        ? [{ name: `${layout!.label}`, source: docs.map((d) => d.path).join(', '), pages: layoutPagesState }]
        : (doc ? docs : []).map((d) => ({ name: d.name, source: d.path, pages: d.pages }))
      const started = Date.now()
      const jobIds: number[] = []
      for (const b of batches) {
        jobIds.push(await runPrint({ jobName: b.name, source: b.source, pages: b.pages, options: opts, sheetBack: caps.sheetBack },
          (p) => setJob({ stage: p.stage === 'rendering' ? `Preparing ${b.name}` : p.stage === 'sending' ? 'Sending to printer' : 'Sent', page: p.page, total: p.total }),
          abort.current.signal))
      }
      setTracking({ jobIds, done: [], started, estimate: estimate?.seconds ?? 60, state: 'Waiting in the printer queue' })
      toast(batches.length === 1 ? 'Sent to the printer' : `${batches.length} files sent to the printer`)
    } catch (e) {
      if (!abort.current.signal.aborted) toast(cleanError(e), 'crit')
    } finally {
      off()
      setJob(null)
    }
  }

  async function savePreset(): Promise<void> {
    if (!settings) return
    const p: PrintPreset = { id: `p-${Date.now()}`, name: `${mediaLabel(opts.media)} ${opts.color === 'color' ? 'colour' : 'B&W'}${opts.sides !== 'one-sided' ? ', double-sided' : ''}`, emoji: '⭐', options: { ...opts, pageRange: '', copies: 1 } }
    await saveSettings({ presets: [...settings.presets, p] })
    setPresetId(p.id)
    toast(`Saved preset “${p.name}”`)
  }

  const media = caps?.media.length ? caps.media : [DEFAULT_PRINT_OPTIONS.media]
  const types = caps?.mediaTypes.length ? caps.mediaTypes.filter((t) => MEDIA_TYPE_LABELS[t]) : ['stationery']
  const isPhotoPaper = /photo|index|5x7|square|hagaki/.test(opts.media)

  return (
    <div className="page"
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const paths = [...e.dataTransfer.files].map((f) => window.printdock.pathForFile(f)).filter(Boolean); if (paths.length) void addPaths(paths) }}>
      <div className="page-head">
        <div><h1>Print</h1><p>Drop files anywhere on this page. PDFs, photos, Word, Excel and PowerPoint all work.</p></div>
        <div className="chips">
          {settings?.presets.map((p) => <button key={p.id} className={`chip ${presetId === p.id ? 'on' : ''}`} onClick={() => applyPreset(p)}>{p.emoji} {p.name}</button>)}
        </div>
      </div>

      <div className="split right">
        <section className="stack">
          {docs.length === 0 ? (
            <div className={`drop ${over ? 'over' : ''}`}>
              <FilePlus2 size={40} /><h2 style={{ margin: '8px 0 4px' }}>Drop files here</h2>
              <p className="small">or</p>
              <button className="btn primary" onClick={async () => addOpened(await window.printdock.pickFiles())}>Choose files…</button>
            </div>
          ) : (
            <div className="card">
              <div className="card-head">
                <h2>Files</h2>
                <button className="btn" onClick={async () => addOpened(await window.printdock.pickFiles())}><FilePlus2 size={15} />Add</button>
              </div>
              <div className="files">
                {docs.map((d) => (
                  <div key={d.id} className={`file ${doc?.id === d.id ? 'on' : ''}`} onClick={() => setActive(d.id)}>
                    {d.kind === 'image' ? <ImageIcon size={16} /> : <FileText size={16} />}
                    <span className="name">{d.name}</span>
                    <span className="muted small num">{d.pages.length} page{d.pages.length === 1 ? '' : 's'}</span>
                    <button className="btn ghost icon" title="Remove" onClick={(e) => { e.stopPropagation(); d.close(); setDocs((x) => x.filter((y) => y.id !== d.id)) }}><Trash2 size={14} /></button>
                  </div>
                ))}
                {loading && <div className="file"><Loader2 size={16} className="spin" />Opening…</div>}
              </div>
            </div>
          )}

          {allImages && (
            <div className="card stack">
              <h2>Photo layout</h2>
              <div className="chips">
                <button className={`chip ${layoutId === 'none' ? 'on' : ''}`} onClick={() => setLayoutId('none')}>One per page</button>
                {PHOTO_LAYOUTS.map((l) => <button key={l.id} className={`chip ${layoutId === l.id ? 'on' : ''}`} onClick={() => setLayoutId(l.id)}>{l.label}</button>)}
              </div>
              {layout && <p className="small muted" style={{ margin: 0 }}>{cellsPerPage(layout, parseMediaKeyword(layout.media)!)} per sheet of {mediaLabel(layout.media)}. {layout.note}</p>}
            </div>
          )}

          {sources.length > 0 && (
            <div className="grid cols-2" style={{ alignItems: 'start' }}>
              <div className="card">
                <div className="card-head"><h2>Preview</h2><span className="muted small">{mediaLabel(opts.media)}</span></div>
                <div className="sheet-preview"><canvas ref={preview} /></div>
              </div>
              <div className="card">
                <div className="card-head"><h2>Pages</h2><span className="muted small">{sources.length}</span></div>
                <div className="thumbs" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))', maxHeight: 520, overflowY: 'auto' }}>
                  {(layoutPagesState ? [] : thumbs[doc?.id ?? ''] ?? []).map((t, i) => {
                    let inRange = true
                    try { inRange = parsePageRange(opts.pageRange, sources.length).includes(i) } catch { /* invalid range shown elsewhere */ }
                    return <div key={i} className="thumb" style={{ opacity: inRange ? 1 : 0.35 }}><div className="img" style={{ cursor: 'zoom-in' }} title="View full screen" onClick={() => setViewing(i)}><img src={t} alt={`Page ${i + 1}`} /><span className="n">{i + 1}</span></div></div>
                  })}
                  {layoutPagesState && <p className="small muted">{layoutPagesState.length} composed sheet{layoutPagesState.length === 1 ? '' : 's'} <button className="btn ghost small" onClick={() => setViewing(0)}>View</button></p>}
                </div>
              </div>
            </div>
          )}

          {sources.length > 0 && faces && (
            <div className="card">
              <div className="card-head"><h2>How it comes out</h2><span className="muted small">{sheets} sheet{sheets === 1 ? '' : 's'}</span></div>
              <div style={opts.color === 'monochrome' ? { filter: 'grayscale(1)' } : undefined}>
                <DuplexPreview faces={faceThumbs} sides={opts.sides} />
              </div>
            </div>
          )}
        </section>

        <aside className="card stack">
          <h2>Options</h2>
          <div className="grid cols-2">
            <Field label="Copies">
              <div className="row" style={{ flexWrap: 'nowrap', gap: 4 }}>
                <button className="btn icon" onClick={() => set('copies', Math.max(1, opts.copies - 1))}><Minus size={14} /></button>
                <input className="input num" style={{ textAlign: 'center' }} value={opts.copies} onChange={(e) => set('copies', Math.max(1, Math.min(99, Number(e.target.value) || 1)))} />
                <button className="btn icon" onClick={() => set('copies', Math.min(99, opts.copies + 1))}><Plus size={14} /></button>
              </div>
            </Field>
            <Field label="Pages"><input className="input" placeholder="All, or e.g. 1-3, 5" value={opts.pageRange} onChange={(e) => set('pageRange', e.target.value)} style={rangeError ? { borderColor: 'var(--crit)' } : undefined} /></Field>
          </div>
          <Field label="Sides">
            <SidesPicker value={opts.sides} onChange={(v) => set('sides', v)} />
          </Field>
          <Field label="Colour">
            <Seg value={opts.color} onChange={(v) => set('color', v)} options={[{ value: 'color', label: 'Colour' }, { value: 'monochrome', label: 'Black & white' }]} />
          </Field>
          <Field label="Quality">
            <Seg value={opts.quality} onChange={(v) => set('quality', v)} options={[{ value: 3, label: 'Draft' }, { value: 4, label: 'Standard' }, { value: 5, label: 'High' }]} />
          </Field>
          <Field label="Paper size">
            <select className="select" value={opts.media} onChange={(e) => set('media', e.target.value)}>
              {media.map((m) => <option key={m} value={m}>{mediaLabel(m)}{status?.mediaReady.includes(m) ? ' (set on printer)' : ''}</option>)}
            </select>
          </Field>
          <Field label="Paper type">
            <select className="select" value={opts.mediaType} onChange={(e) => set('mediaType', e.target.value)}>
              {types.map((t) => <option key={t} value={t}>{mediaTypeLabel(t)}</option>)}
            </select>
          </Field>
          <Field label="Fit">
            <Seg value={opts.fit} onChange={(v) => set('fit', v)} options={[{ value: 'fit', label: 'Fit page' }, { value: 'fill', label: 'Fill page' }, { value: 'actual', label: 'Actual size' }]} />
          </Field>
          <Field label="Orientation">
            <Seg value={opts.orientation} onChange={(v) => set('orientation', v)} options={[{ value: 'auto', label: 'Auto' }, { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }]} />
          </Field>
          <Toggle on={opts.borderless} onChange={(v) => set('borderless', v)} disabled={!caps?.marginsZero || !isPhotoPaper} label="Borderless" hint={isPhotoPaper ? 'Edge-to-edge on photo paper' : 'For photo paper sizes'} />
          {opts.sides !== 'one-sided' && <div className="notice small">Double-sided printing is automatic. Plain paper only: {mediaLabel(opts.media)}.</div>}
          <span className="small muted">Comes out in order: page 1 on top, face up.</span>
          <div className="divider" />
          {rangeError && <div className="notice crit small">That page range isn't valid.</div>}
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="muted small num">{faces ? `${faces.filter((f) => f !== null).length} page${faces.length === 1 ? '' : 's'} on ${sheets} sheet${sheets === 1 ? '' : 's'}` : ''}</span>
            <button className="btn ghost small" onClick={() => void savePreset()}><Save size={14} />Save preset</button>
          </div>
          {estimate && docs.length > 0 && (
            <div className="estimate">
              <Clock size={15} />
              <div>
                <span>About <b>{formatDuration(estimate.seconds)}</b> to print{docs.length > 1 && !layoutPagesState ? ` all ${docs.length} files` : ''}</span>
                <div className="small muted">{estimate.learnedFrom ? `Learned from ${estimate.learnedFrom} of your print jobs.` : `From the printer's rated speed (${ppm} pages a minute black, ${ppmColor} colour). It gets more accurate as you print.`}</div>
              </div>
            </div>
          )}
          {tracking && (
            <div className="stack" style={{ gap: 6 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="small row" style={{ gap: 6 }}><Loader2 size={14} className="spin" />{tracking.state}{tracking.jobIds.length > 1 ? ` (${tracking.done.length} of ${tracking.jobIds.length} done)` : ''}</span>
                <span className="small muted num">{status?.reasons.some((r) => r.severity === 'error') ? 'stopped: see below' : (now - tracking.started) / 1000 < tracking.estimate ? `about ${formatDuration(tracking.estimate - (now - tracking.started) / 1000)} left` : 'almost done'}</span>
              </div>
              <div className="progress"><div style={{ width: `${Math.min(97, ((now - tracking.started) / 1000 / tracking.estimate) * 100)}%` }} /></div>
            </div>
          )}
          {job ? (
            <div className="stack" style={{ gap: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}><span className="small">{job.stage}{job.stage.startsWith('Preparing') ? ` (page ${job.page} of ${job.total})` : ''}</span><button className="btn ghost icon" title="Cancel" onClick={() => abort.current?.abort()}><X size={15} /></button></div>
              <div className="progress"><div style={{ width: `${job.size ? ((job.sent ?? 0) / job.size) * 100 : (job.page / Math.max(1, job.total)) * 100}%` }} /></div>
            </div>
          ) : (
            <button className="btn primary big" disabled={!docs.length || rangeError || !status?.reachable || !caps} onClick={() => void printAll()}>
              <Printer size={18} />Print{docs.length > 1 && !layoutPagesState ? ` ${docs.length} files` : ''}
            </button>
          )}
          {!status?.reachable && <span className="small muted">The printer is offline.</span>}
          {status?.reasons.filter((r) => r.severity === 'error' || r.severity === 'warning').map((r) => (
            <div key={r.keyword} className={`notice small ${r.severity === 'error' ? 'crit' : 'warn'}`}>{r.message}</div>
          ))}
        </aside>
      </div>
      {viewing !== null && viewerItems.length > 0 && <Viewer items={viewerItems} start={viewing} onClose={() => setViewing(null)} />}
    </div>
  )
}
