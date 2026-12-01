import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowDownUp, ArrowLeft, ArrowRight, Clock, Copy, Crop, FileSearch, FolderOpen, ListOrdered, Loader2, RotateCcw, RotateCw, ScanLine, Trash2, X } from 'lucide-react'
import { SCAN_AREAS, type ScanColor } from '@shared/escl'
import { expandPattern } from '@shared/defaults'
import { estimateSave, estimateScan, formatDuration } from '@shared/estimate'
import type { ScanProfile, ScanProgress } from '@shared/types'
import { cleanError, useAction, useApp } from '../state'
import { Field, Modal, Seg, Toggle } from '../components'
import { crop, fingerprint, fromStored, headerFooterStrip, rotate, sameSide, straighten, toScanImage, type ScanImage } from '../lib/imaging'
import { duplexCandidates, parsePageNumber, pickOrder } from '../lib/order'
import { recordTiming, useTimings } from '../lib/timings'
import { Viewer, type ViewerItem } from '../Viewer'
import { FeederTurnAnimation } from '../animations'
import { Cropper, type Rect } from './Cropper'

type Phase = 'idle' | 'scanning' | 'flip' | 'saving'

const meta = (p: ScanImage): { id: string; width: number; height: number; dpi: number; blank?: boolean } =>
  ({ id: p.id, width: p.width, height: p.height, dpi: p.dpi, blank: p.blank })

/** True when the "back sides" are really the fronts scanned again (the stack was turned over). */
async function looksLikeFrontsAgain(fronts: ScanImage[], backsReversed: ScanImage[]): Promise<boolean> {
  const backs = [...backsReversed].reverse()
  const pairs = Math.min(fronts.length, backs.length)
  if (!pairs) return false
  let same = 0, compared = 0
  for (let i = 0; i < pairs; i++) {
    if (fronts[i].blank || backs[i].blank) continue
    compared++
    if (sameSide(await fingerprint(fronts[i]), await fingerprint(backs[i])) > 0.93) same++
  }
  return compared > 0 && same / compared >= 0.6
}

export function Scan(): React.JSX.Element {
  const { settings, saveSettings, status, caps, intent, clearIntent, toast } = useApp()
  const profiles = settings?.profiles ?? []
  const timings = useTimings()
  const [profileId, setProfileId] = useState(settings?.defaultProfile ?? 'document')
  const [cfg, setCfg] = useState<ScanProfile | null>(null)
  const [pages, setPages] = useState<ScanImage[]>([])
  const [fronts, setFronts] = useState<ScanImage[]>([])
  const [phase, setPhase] = useState<Phase>('idle')
  const [progress, setProgress] = useState<ScanProgress | null>(null)
  const [fileName, setFileName] = useState('')
  const [saved, setSaved] = useState<string[]>([])
  const [cropping, setCropping] = useState<ScanImage | null>(null)
  const [cropRect, setCropRect] = useState<Rect>({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 })
  const [preview, setPreview] = useState<{ img: ScanImage; rect: Rect } | null>(null)
  const [ocrText, setOcrText] = useState<string | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const [flipWarning, setFlipWarning] = useState<string | null>(null)
  const [expected, setExpected] = useState(5)
  const [scanStarted, setScanStarted] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const [busy, run] = useAction()
  const batch = useRef<ScanImage[]>([])
  const pending = useRef<Promise<void>>(Promise.resolve())
  const restored = useRef(false)
  const persisted = useRef(new Set<string>())
  const savedIds = useRef('')

  const freshName = (p: ScanProfile): string => expandPattern(p.filePattern, { name: p.name.replace(/ to PDF$/, ''), user: window.printdock.user })
  const nameEdited = useRef(false)

  // Load the chosen profile into the editable settings. When the same profile is saved
  // (a new folder, auto-save switched), only those settings change.
  useEffect(() => {
    const p = profiles.find((x) => x.id === profileId) ?? profiles[0]
    if (!p) return
    setCfg((c) => (c && c.id === p.id ? { ...c, folder: p.folder, afterScan: p.afterScan } : { ...p }))
    if (cfg?.id !== p.id) setFileName(freshName(p))
  }, [profileId, settings?.profiles])

  /** Remembers where and whether scans are saved, for every profile, so it sticks after a restart. */
  async function keep(patch: Pick<Partial<ScanProfile>, 'folder' | 'afterScan'>): Promise<void> {
    if (!cfg || !settings) return
    setCfg((c) => (c ? { ...c, ...patch } : c))
    await saveSettings({ profiles: settings.profiles.map((p) => ({ ...p, ...patch })), ...(patch.folder ? { scanFolder: patch.folder } : {}) })
  }

  // Bring back pages that were scanned but not saved before PrintDock last closed.
  const restoring = useRef(false)
  useEffect(() => {
    if (restoring.current) return
    restoring.current = true
    void window.printdock.draftLoad().then(async (d) => {
      if (d) {
        const rebuild = (list: typeof d.manifest.pages): Promise<ScanImage[]> =>
          Promise.all(list.filter((m) => d.images[m.id]).map((m) => fromStored(m, d.images[m.id])))
        const [pg, fr] = await Promise.all([rebuild(d.manifest.pages), rebuild(d.manifest.fronts)])
        ;[...pg, ...fr].forEach((p) => persisted.current.add(p.id))
        setPages(pg)
        setFronts(fr)
        if (d.manifest.phase === 'flip' && fr.length) setPhase('flip')
        if (d.manifest.fileName) setFileName(d.manifest.fileName)
        const count = d.manifest.phase === 'flip' ? fr.length : pg.length
        if (count) toast(`Brought back ${count} unsaved scanned page${count === 1 ? '' : 's'}`)
      }
      restored.current = true
    }).catch(() => { restored.current = true })
  }, [])

  // Keep unsaved pages on disk until they are saved or cleared.
  useEffect(() => {
    if (!restored.current || phase === 'saving') return
    const t = setTimeout(() => {
      void (async () => {
        const ids = pages.map((p) => p.id).join(',')
        if ((!pages.length && !fronts.length) || (ids === savedIds.current && !fronts.length)) {
          await window.printdock.draftClear()
          persisted.current.clear()
          return
        }
        for (const p of [...pages, ...fronts]) {
          if (persisted.current.has(p.id)) continue
          await window.printdock.draftPut(p.id, p.jpeg)
          persisted.current.add(p.id)
        }
        await window.printdock.draftManifest({ pages: pages.map(meta), fronts: fronts.map(meta), phase: phase === 'flip' ? 'flip' : 'idle', fileName, at: Date.now() })
      })().catch(() => undefined)
    }, 600)
    return () => clearTimeout(t)
  }, [pages, fronts, phase, fileName])

  // Pages arrive one by one while the feeder runs.
  useEffect(() => {
    const offs = [
      window.printdock.on('scan-progress', setProgress),
      window.printdock.on('scan-page', (p) => {
        pending.current = pending.current.then(async () => {
          let img = await toScanImage(p.jpeg, p.dpi)
          if (cfg?.autoStraighten && img.blank !== true) {
            // Pages put in the feeder the wrong way round come out upside down: turn them first.
            const o = await window.printdock.orientation(img.jpeg).catch(() => ({ degrees: 0, confidence: 0 }))
            if (o.degrees === 180 && o.confidence >= 1) img = await rotate(img, 2)
            img = await straighten(img).catch(() => img)
          }
          batch.current.push(img)
          setPages((cur) => [...cur, img])
        })
      })
    ]
    return () => offs.forEach((o) => o())
  }, [cfg?.autoStraighten])

  // A clock for "about … left" while scanning.
  useEffect(() => {
    if (phase !== 'scanning') return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [phase])

  // "Scan" from the Home screen or the tray starts straight away.
  useEffect(() => {
    if (intent === 'start' && cfg && status?.reachable && phase === 'idle') { clearIntent(); void startScan(false) }
  }, [intent, cfg, status?.reachable])

  const feederCaps = caps?.scanner?.feeder
  const set = <K extends keyof ScanProfile>(k: K, v: ScanProfile[K]): void => setCfg((c) => (c ? { ...c, [k]: v } : c))

  /** Page numbers printed in each page's header or footer (null when there isn't one). */
  async function readPageNumbers(list: ScanImage[]): Promise<Map<string, number | null>> {
    const out = new Map<string, number | null>()
    const todo = list.filter((p) => !p.blank)
    for (let i = 0; i < todo.length; i++) {
      setProgress({ phase: 'scanning', pages: i, message: `Checking the page order (${i + 1} of ${todo.length})…` })
      const text = await window.printdock.ocrText(await headerFooterStrip(todo[i]), todo[i].dpi).catch(() => '')
      out.set(todo[i].id, parsePageNumber(text))
    }
    return out
  }

  /** Keeps whichever arrangement reads in page-number order; the first candidate wins ties. */
  async function putInOrder(candidates: ScanImage[][]): Promise<ScanImage[]> {
    const numbers = await readPageNumbers(candidates[0])
    const { best, index } = pickOrder(candidates, (p) => numbers.get(p.id) ?? null)
    if (index !== 0) toast('Put the pages back in order using their page numbers')
    return best
  }

  /** Blank pages are kept and marked; the user deletes them with one click. */
  const noteBlanks = (list: ScanImage[]): ScanImage[] => {
    const n = cfg?.removeBlank ? list.filter((p) => p.blank).length : 0
    if (n) toast(`${n} page${n === 1 ? ' looks' : 's look'} blank. They're marked; delete them with “Delete blank pages”.`)
    return list
  }

  async function startScan(backs: boolean, region?: Rect & { fromPreview?: boolean }): Promise<void> {
    if (!cfg) return
    batch.current = []
    setSaved([])
    setFlipWarning(null)
    setPhase('scanning')
    const doubleSided = cfg.doubleSided && cfg.source === 'Feeder'
    if (!backs && !nameEdited.current) setFileName(freshName(cfg))
    if (!backs) setPages([])
    else setPages(fronts)
    const t0 = Date.now()
    setScanStarted(t0)
    try {
      await window.printdock.startScan({
        source: cfg.source, color: cfg.color, dpi: cfg.dpi, area: cfg.area,
        intent: cfg.format === 'jpeg' && cfg.color === 'RGB24' ? 'Photo' : 'Document',
        region: region ? { x: Math.round(region.x * 2550), y: Math.round(region.y * 3508), w: Math.round(region.w * 2550), h: Math.round(region.h * 3508) } : undefined
      })
      await pending.current
      const got = batch.current
      if (got.length) void recordTiming({ kind: 'scan', shape: { source: cfg.source, color: cfg.color === 'RGB24', dpi: cfg.dpi, pages: got.length }, seconds: (Date.now() - t0) / 1000, at: Date.now() })

      if (doubleSided && !backs) {
        // Keep blank fronts for now: removing them before pairing would shift every back onto the wrong sheet.
        setFronts(got)
        setPages(got)
        setPhase(got.length ? 'flip' : 'idle')
        return
      }
      if (backs) {
        if (await looksLikeFrontsAgain(fronts, got)) {
          setPages(fronts)
          setPhase('flip')
          setFlipWarning('These look like the same sides again, so the stack was probably turned over. Put it back the way the guide shows and scan the other sides again.')
          return
        }
        if (got.length !== fronts.length) {
          toast(`${fronts.length} fronts but ${got.length} backs: check the pages are in the right order`, 'crit')
        }
        // Pair fronts with backs (blanks still in place so nothing shifts), then let page numbers settle the order.
        const merged = noteBlanks(await putInOrder(duplexCandidates(fronts, got)))
        setPages(merged)
        setFronts([])
        setPhase('idle')
        if (cfg.afterScan !== 'review' && merged.length) await save(cfg.afterScan === 'save-open', merged)
        return
      }
      const list = noteBlanks(cfg.source === 'Feeder' && got.length > 1 ? await putInOrder([got, [...got].reverse()]) : got)
      setPages(list)
      setPhase('idle')
      if (cfg.afterScan !== 'review' && list.length) await save(cfg.afterScan === 'save-open', list)
    } catch (e) {
      setPhase(backs ? 'flip' : 'idle')
      if (backs) setPages(fronts)
      toast(cleanError(e), 'crit')
    } finally {
      setScanStarted(null)
    }
  }

  async function doPreview(): Promise<void> {
    if (!cfg) return
    setPhase('scanning')
    batch.current = []
    try {
      await window.printdock.startScan({ source: 'Platen', color: 'RGB24', dpi: 75, area: 'max', intent: 'Preview' })
      await pending.current
      const img = batch.current[0]
      setPages((p) => p.filter((x) => x.id !== img?.id))
      if (img) setPreview({ img, rect: { x: 0.02, y: 0.02, w: 0.6, h: 0.45 } })
    } catch (e) {
      toast(cleanError(e), 'crit')
    } finally {
      setPhase('idle')
    }
  }

  async function save(open: boolean, list = pages, replace?: string[]): Promise<void> {
    if (!cfg || !list.length) return
    setPhase('saving')
    const t0 = Date.now()
    const ocr = cfg.format === 'pdf' && cfg.ocr
    try {
      const files = await window.printdock.saveScan({
        pages: list.map((p) => ({ jpeg: p.jpeg, width: p.width, height: p.height, dpi: p.dpi })),
        format: cfg.format, ocr, folder: cfg.folder || settings!.scanFolder,
        fileName: fileName.trim() || 'Scan', open, replace
      })
      void recordTiming({ kind: 'save', shape: { pages: list.length, ocr }, seconds: (Date.now() - t0) / 1000, at: Date.now() })
      savedIds.current = list.map((p) => p.id).join(',')
      setSaved(files)
      nameEdited.current = false
      if (!replace) toast(files.length === 1 ? `Saved ${files[0].split(/[\\/]/).pop()}` : `Saved ${files.length} files`)
    } catch (e) {
      toast(cleanError(e), 'crit')
    } finally {
      setPhase('idle')
      setProgress(null)
    }
  }

  useEffect(() => {
    if (!cfg || cfg.afterScan === 'review' || !saved.length || phase !== 'idle' || !pages.length) return
    if (pages.map((p) => p.id).join(',') === savedIds.current) return
    const t = setTimeout(() => { void save(false, pages, saved) }, 1200)
    return () => clearTimeout(t)
  }, [pages, saved, phase, cfg?.afterScan])

  const replace = (id: string, img: ScanImage): void => setPages((ps) => ps.map((p) => (p.id === id ? img : p)))
  const move = (i: number, d: number): void => setPages((ps) => {
    const j = i + d
    if (j < 0 || j >= ps.length) return ps
    const out = [...ps]; [out[i], out[j]] = [out[j], out[i]]; return out
  })

  async function saveAsProfile(): Promise<void> {
    if (!cfg || !settings) return
    const id = `custom-${Date.now()}`
    const p: ScanProfile = { ...cfg, id, name: `${cfg.source === 'Feeder' ? 'Feeder' : 'Glass'} ${cfg.color === 'RGB24' ? 'colour' : 'grey'} ${cfg.dpi} dpi`, emoji: '⭐' }
    await saveSettings({ profiles: [...settings.profiles, p] })
    setProfileId(id)
    toast(`Saved profile “${p.name}”. Rename it in App settings.`)
  }

  const viewerItems = useMemo<ViewerItem[]>(() => pages.map((p, i) => ({
    key: p.id,
    label: `Page ${i + 1}`,
    load: () => Promise.resolve(URL.createObjectURL(new Blob([p.jpeg.slice()], { type: 'image/jpeg' })))
  })), [pages])

  const feederEmpty = cfg?.source === 'Feeder' && !!status?.scanner && !status.scanner.adfLoaded
  const canScan = !!status?.reachable && phase === 'idle' && !!cfg && !feederEmpty
  const sources = useMemo(() => [
    { value: 'Feeder' as const, label: 'Document feeder', disabled: !feederCaps && !!caps?.scanner },
    { value: 'Platen' as const, label: 'Glass' }
  ], [feederCaps, caps?.scanner])

  if (!cfg || !settings) return <div className="page"><p className="muted">Loading…</p></div>

  // Time estimates from the printer's speed, corrected by this PC's past scans.
  const shapeFor = (n: number): { source: 'Feeder' | 'Platen'; color: boolean; dpi: number; pages: number } => ({ source: cfg.source, color: cfg.color === 'RGB24', dpi: cfg.dpi, pages: n })
  const plannedPages = cfg.source === 'Feeder' ? expected * (cfg.doubleSided ? 2 : 1) : 1
  const scanEst = estimateScan(shapeFor(plannedPages), timings)
  const perPage = Math.max(1, estimateScan(shapeFor(2), timings).seconds - estimateScan(shapeFor(1), timings).seconds)
  const ocr = cfg.format === 'pdf' && cfg.ocr
  const saveEst = estimateSave({ pages: Math.max(1, pages.length || plannedPages), ocr }, timings)
  const backsEst = estimateScan(shapeFor(fronts.length), timings)
  const elapsed = scanStarted ? (now - scanStarted) / 1000 : 0
  const learned = scanEst.learnedFrom ? `learned from ${scanEst.learnedFrom} of your scans` : "from the printer's rated speed"

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Scan</h1><p>Pick a profile, check the settings, press Scan. Pages appear below as they come out.</p></div>
        <div className="chips">
          {profiles.map((p) => (
            <button key={p.id} className={`chip ${p.id === profileId ? 'on' : ''}`} onClick={() => setProfileId(p.id)}><span>{p.emoji}</span>{p.name}</button>
          ))}
        </div>
      </div>

      <div className="split">
        <aside className="card stack">
          <Field label="Where are the pages?">
            <Seg value={cfg.source} onChange={(v) => set('source', v)} options={sources} />
          </Field>
          {cfg.source === 'Feeder' && (
            <div className={`notice ${status?.scanner?.adfLoaded ? 'ok' : 'crit'}`}>
              {status?.scanner?.adfLoaded
                ? 'Pages detected in the feeder.'
                : <span><b>No paper in the feeder.</b> Put up to {caps?.scanner?.feederCapacity || 35} pages on the document tray, face up, top edge into the feeder on the left.</span>}
            </div>
          )}
          <Field label="Colour">
            <Seg<ScanColor> value={cfg.color} onChange={(v) => set('color', v)} options={[{ value: 'RGB24', label: 'Colour' }, { value: 'Grayscale8', label: 'Black & white' }]} />
          </Field>
          <div className="grid cols-2">
            <Field label="Resolution">
              <select className="select" value={cfg.dpi} onChange={(e) => set('dpi', Number(e.target.value))}>
                {(caps?.scanner?.platen?.resolutions ?? [75, 100, 150, 200, 300, 600]).map((r) => <option key={r} value={r}>{r} dpi{r === 200 ? ' (documents)' : r === 300 ? ' (good)' : r === 600 ? ' (photos)' : ''}</option>)}
              </select>
            </Field>
            <Field label="Page size">
              <select className="select" value={cfg.area} onChange={(e) => set('area', e.target.value)}>
                {SCAN_AREAS.filter((a) => cfg.source === 'Feeder' ? a.id !== 'max' && a.id !== 'card' : a.id !== 'legal').map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Save as">
            <Seg value={cfg.format} onChange={(v) => set('format', v)} options={[{ value: 'pdf', label: 'PDF' }, { value: 'jpeg', label: 'JPEG images' }]} />
          </Field>
          <div className="stack" style={{ gap: 4 }}>
            <Toggle on={cfg.ocr && cfg.format === 'pdf'} disabled={cfg.format !== 'pdf'} onChange={(v) => set('ocr', v)} label="Searchable PDF (OCR)" hint="English and Tamil text becomes searchable and copyable" />
            <Toggle on={cfg.removeBlank} onChange={(v) => set('removeBlank', v)} label="Spot blank pages" hint="Marks them so you can delete them in one click" />
            <Toggle on={cfg.autoStraighten} onChange={(v) => set('autoStraighten', v)} label="Straighten and turn pages upright" hint="Fixes crooked and upside-down pages" />
            <Toggle on={cfg.afterScan !== 'review'} onChange={(v) => void keep({ afterScan: v ? 'save' : 'review' })} label="Save automatically" hint={`Every scan is saved to ${(cfg.folder || settings.scanFolder).split(/[\\/]/).slice(-2).join('\\')} as soon as it's done; edits update the same file`} />
            <Toggle on={cfg.doubleSided && cfg.source === 'Feeder'} disabled={cfg.source !== 'Feeder'} onChange={(v) => set('doubleSided', v)} label="Double-sided pages" hint="Scans one side, then shows how to put the stack back for the other. Pages are put in order and turned upright automatically" />
          </div>
          <Field label="Save scans to">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="input" value={cfg.folder || settings.scanFolder} readOnly title={cfg.folder || settings.scanFolder} />
              <button className="btn icon" title="Choose the folder" onClick={async () => { const f = await window.printdock.pickFolder(cfg.folder || settings.scanFolder); if (f) await keep({ folder: f }) }}><FolderOpen size={16} /></button>
            </div>
          </Field>
          <div className="estimate">
            <Clock size={15} />
            <div>
              {cfg.source === 'Feeder' ? (
                <span>About <b>{formatDuration(scanEst.seconds)}</b> for
                  <input className="input num est-n" type="number" min={1} max={35} value={expected} onChange={(e) => setExpected(Math.min(35, Math.max(1, Number(e.target.value) || 1)))} aria-label="Sheets in the feeder" />
                  sheet{expected === 1 ? '' : 's'}{cfg.doubleSided ? ', both sides' : ''}</span>
              ) : (
                <span>About <b>{formatDuration(scanEst.seconds)}</b> for one page</span>
              )}
              <div className="small muted">Roughly {formatDuration(perPage)} a page{ocr ? `, then about ${formatDuration(estimateSave({ pages: plannedPages, ocr }, timings).seconds)} to make it searchable` : ''}. Estimated {learned}.</div>
            </div>
          </div>
          <div className="row">
            <button className="btn primary big" style={{ flex: 1 }} disabled={!canScan} onClick={() => void startScan(false)}>
              {phase === 'scanning' ? <Loader2 size={18} className="spin" /> : <ScanLine size={18} />}{phase === 'scanning' ? 'Scanning…' : 'Scan'}
            </button>
            {cfg.source === 'Platen' && <button className="btn big" disabled={!canScan} onClick={() => void doPreview()} title="Quick low-resolution scan to pick an area">Preview</button>}
          </div>
          <button className="btn ghost small" onClick={() => void saveAsProfile()}>Save these settings as a profile</button>
        </aside>

        <section className="stack">
          {(phase === 'scanning' || phase === 'saving') && (
            <div className="card row" style={{ justifyContent: 'space-between' }}>
              <span className="row"><Loader2 size={16} className="spin" />{progress?.message ?? (phase === 'saving' ? 'Saving…' : 'Starting the scanner…')}</span>
              <span className="small muted num">
                {phase === 'scanning' && fronts.length > 0 && `about ${formatDuration(Math.max(1, backsEst.seconds - elapsed))} left`}
                {phase === 'scanning' && !fronts.length && `${formatDuration(elapsed)} so far, about ${formatDuration(perPage)} a page`}
                {phase === 'saving' && `about ${formatDuration(saveEst.seconds)}`}
              </span>
              {phase === 'scanning' && <button className="btn" onClick={() => void window.printdock.cancelScan()}><X size={15} />Cancel</button>}
            </div>
          )}
          {phase === 'flip' && (
            <div className="card stack">
              <div className="card-head">
                <h2>Now the other sides</h2>
                <span className="small muted">{fronts.length} side{fronts.length === 1 ? '' : 's'} scanned · the other sides take about {formatDuration(backsEst.seconds)}</span>
              </div>
              {flipWarning && <div className="notice warn"><AlertTriangle size={18} /><div>{flipWarning}</div></div>}
              <FeederTurnAnimation sheets={fronts.length} />
              <div className="row">
                <button className="btn primary" disabled={!status?.scanner?.adfLoaded} onClick={() => void startScan(true)}>Scan the other sides</button>
                <button className="btn" onClick={() => { setPhase('idle'); setFronts([]); setFlipWarning(null); setPages((ps) => noteBlanks(ps)) }}>Skip, one side only</button>
                {!status?.scanner?.adfLoaded && <span className="small" style={{ color: 'var(--crit)' }}>No paper in the feeder yet…</span>}
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-head">
              <h2>{pages.length ? `${pages.length} page${pages.length === 1 ? '' : 's'}` : 'Scanned pages'}</h2>
              {pages.length > 0 && phase !== 'scanning' && (
                <div className="row" style={{ gap: 4 }}>
                  {cfg.removeBlank && phase === 'idle' && pages.some((p) => p.blank) && (
                    <button className="btn danger" title="Delete every page marked Blank?" onClick={() => {
                      const n = pages.filter((p) => p.blank).length
                      setPages((ps) => ps.filter((p) => !p.blank))
                      toast(`Deleted ${n} blank page${n === 1 ? '' : 's'}`)
                    }}><Trash2 size={15} />Delete {pages.filter((p) => p.blank).length} blank page{pages.filter((p) => p.blank).length === 1 ? '' : 's'}?</button>
                  )}
                  {pages.length > 1 && phase === 'idle' && (
                    <>
                      <button className="btn ghost" title="Read the page numbers and put the pages in order" disabled={busy} onClick={() => run(async () => {
                        setPhase('scanning')
                        try {
                          const ordered = await putInOrder([pages, [...pages].reverse()])
                          if (ordered === pages) toast('The pages are already in order (or have no page numbers)')
                          setPages(ordered)
                        } finally { setPhase('idle'); setProgress(null) }
                      })}><ListOrdered size={15} />Order by page numbers</button>
                      <button className="btn ghost" title="Reverse the order of all pages" onClick={() => setPages((ps) => [...ps].reverse())}><ArrowDownUp size={15} />Reverse</button>
                    </>
                  )}
                  <button className="btn ghost" onClick={() => {
                    setPages([]); setFronts([]); setSaved([]); setFlipWarning(null)
                    if (phase === 'flip') setPhase('idle')
                    if (cfg) setFileName(expandPattern(cfg.filePattern, { name: cfg.name.replace(/ to PDF$/, ''), user: window.printdock.user }))
                  }}><Trash2 size={15} />Clear</button>
                </div>
              )}
            </div>
            {pages.length === 0 ? (
              <div className="empty"><ScanLine size={36} /><h3>No pages yet</h3><div className="small">Scanned pages show up here. Click one to see it full screen; you can rotate, crop, reorder or delete pages before saving.</div></div>
            ) : (
              <div className="thumbs">
                {pages.map((p, i) => (
                  <div key={p.id} className="thumb">
                    <div className="img" onClick={() => setViewing(i)} title="View full screen" style={{ cursor: 'zoom-in' }}><img src={p.thumb} alt={`Page ${i + 1}`} /><span className="n">{i + 1}</span>{p.blank && cfg.removeBlank && (
                      <>
                        <span className="flag pill warn">Blank?</span>
                        <button className="thumb-del" title="Delete this blank page" onClick={(e) => { e.stopPropagation(); setPages((ps) => ps.filter((x) => x.id !== p.id)) }}><Trash2 size={15} /></button>
                      </>
                    )}</div>
                    <div className="tools">
                      <button className="btn ghost icon" title="Move left" onClick={() => move(i, -1)}><ArrowLeft size={15} /></button>
                      <button className="btn ghost icon" title="Rotate left" onClick={() => run(async () => replace(p.id, await rotate(p, -1)))}><RotateCcw size={15} /></button>
                      <button className="btn ghost icon" title="Rotate right" onClick={() => run(async () => replace(p.id, await rotate(p, 1)))}><RotateCw size={15} /></button>
                      <button className="btn ghost icon" title="Crop" onClick={() => { setCropRect({ x: 0.04, y: 0.04, w: 0.92, h: 0.92 }); setCropping(p) }}><Crop size={15} /></button>
                      <button className="btn ghost icon" title="Copy text" disabled={busy} onClick={() => run(async () => setOcrText(await window.printdock.ocrText(p.jpeg, p.dpi)))}><FileSearch size={15} /></button>
                      <button className="btn ghost icon" title="Delete" onClick={() => setPages((ps) => ps.filter((x) => x.id !== p.id))}><Trash2 size={15} /></button>
                      <button className="btn ghost icon" title="Move right" onClick={() => move(i, 1)}><ArrowRight size={15} /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {pages.length > 0 && phase !== 'flip' && (
            <div className="card stack">
              <div className="grid cols-2">
                <Field label="File name"><input className="input" value={fileName} onChange={(e) => { nameEdited.current = true; setFileName(e.target.value) }} /></Field>
                <Field label="Folder">
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <input className="input" value={cfg.folder || settings.scanFolder} readOnly />
                    <button className="btn icon" title="Change folder" onClick={async () => { const f = await window.printdock.pickFolder(cfg.folder || settings.scanFolder); if (f) await keep({ folder: f }) }}><FolderOpen size={16} /></button>
                  </div>
                </Field>
              </div>
              <div className="row">
                <button className="btn primary" disabled={phase !== 'idle'} onClick={() => void save(false)}>Save {cfg.format === 'pdf' ? 'PDF' : 'images'}</button>
                <button className="btn" disabled={phase !== 'idle'} onClick={() => void save(true)}>Save and open</button>
                {saved.length === 0 && <span className="small muted"><Clock size={13} style={{ verticalAlign: -2 }} /> about {formatDuration(saveEst.seconds)}{ocr ? ' with OCR' : ''}</span>}
                {saved.length > 0 && (
                  <>
                    <span className="pill ok">{cfg.afterScan !== 'review' ? 'Saved automatically' : 'Saved'}</span>
                    <button className="btn ghost" onClick={() => void window.printdock.showInFolder(saved[0])}><FolderOpen size={15} />Show in folder</button>
                    <button className="btn ghost" onClick={() => run(async () => { if (!(await window.printdock.copyFile(saved[0]))) throw new Error('Could not copy the file') }, 'File copied. Paste it into WhatsApp, Gmail or a folder.')}><Copy size={15} />Copy file to share</button>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {viewing !== null && pages.length > 0 && <Viewer items={viewerItems} start={viewing} onClose={() => setViewing(null)} />}

      {cropping && (
        <Modal title="Crop page" wide onClose={() => setCropping(null)}>
          <div style={{ textAlign: 'center' }}><Cropper src={cropping.thumb} value={cropRect} onChange={setCropRect} /></div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setCropping(null)}>Cancel</button>
            <button className="btn primary" onClick={() => run(async () => {
              const r = cropRect
              replace(cropping.id, await crop(cropping, { x: r.x * cropping.width, y: r.y * cropping.height, w: r.w * cropping.width, h: r.h * cropping.height }))
              setCropping(null)
            })}>Crop</button>
          </div>
        </Modal>
      )}

      {preview && (
        <Modal title="Pick the area to scan" wide onClose={() => setPreview(null)}>
          <p className="muted small" style={{ margin: 0 }}>Drag the box over the item on the glass. The final scan uses {cfg.dpi} dpi.</p>
          <div style={{ textAlign: 'center' }}><Cropper src={preview.img.thumb} value={preview.rect} onChange={(rect) => setPreview({ ...preview, rect })} /></div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setPreview(null)}>Cancel</button>
            <button className="btn primary" onClick={() => { const r = preview.rect; setPreview(null); void startScan(false, r) }}>Scan this area</button>
          </div>
        </Modal>
      )}

      {ocrText !== null && (
        <Modal title="Text on this page" onClose={() => setOcrText(null)}>
          <textarea className="input" rows={14} value={ocrText} readOnly />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setOcrText(null)}>Close</button>
            <button className="btn primary" onClick={() => { void navigator.clipboard.writeText(ocrText).then(() => toast('Text copied')) }}>Copy text</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
