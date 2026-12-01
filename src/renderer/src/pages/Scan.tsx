import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Copy, Crop, FileSearch, FolderOpen, Loader2, RotateCcw, RotateCw, ScanLine, Trash2, X } from 'lucide-react'
import { SCAN_AREAS, type ScanColor } from '@shared/escl'
import { expandPattern } from '@shared/defaults'
import type { ScanProfile, ScanProgress } from '@shared/types'
import { cleanError, useAction, useApp } from '../state'
import { Field, Modal, Seg, Toggle } from '../components'
import { crop, interleave, rotate, straighten, toScanImage, type ScanImage } from '../lib/imaging'
import { Cropper, type Rect } from './Cropper'

type Phase = 'idle' | 'scanning' | 'flip' | 'saving'

export function Scan(): React.JSX.Element {
  const { settings, saveSettings, status, caps, intent, clearIntent, toast } = useApp()
  const profiles = settings?.profiles ?? []
  const [profileId, setProfileId] = useState(settings?.defaultProfile ?? 'document')
  const [cfg, setCfg] = useState<ScanProfile | null>(null)
  const [pages, setPages] = useState<ScanImage[]>([])
  const [fronts, setFronts] = useState<ScanImage[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [progress, setProgress] = useState<ScanProgress | null>(null)
  const [fileName, setFileName] = useState('')
  const [saved, setSaved] = useState<string[]>([])
  const [cropping, setCropping] = useState<ScanImage | null>(null)
  const [cropRect, setCropRect] = useState<Rect>({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 })
  const [preview, setPreview] = useState<{ img: ScanImage; rect: Rect } | null>(null)
  const [ocrText, setOcrText] = useState<string | null>(null)
  const [busy, run] = useAction()
  const batch = useRef<ScanImage[]>([])
  const pending = useRef<Promise<void>>(Promise.resolve())

  // Load the chosen profile into the editable settings.
  useEffect(() => {
    const p = profiles.find((x) => x.id === profileId) ?? profiles[0]
    if (p) { setCfg({ ...p }); setFileName(expandPattern(p.filePattern, { name: p.name.replace(/ to PDF$/, ''), user: window.printdock.user })) }
  }, [profileId, settings?.profiles])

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

  // "Scan" from the Home screen or the tray starts straight away.
  useEffect(() => {
    if (intent === 'start' && cfg && status?.reachable && phase === 'idle') { clearIntent(); void startScan(false) }
  }, [intent, cfg, status?.reachable])

  const feederCaps = caps?.scanner?.feeder
  const set = <K extends keyof ScanProfile>(k: K, v: ScanProfile[K]): void => setCfg((c) => (c ? { ...c, [k]: v } : c))

  async function startScan(backs: boolean, region?: Rect & { fromPreview?: boolean }): Promise<void> {
    if (!cfg) return
    batch.current = []
    setSaved([])
    setPhase('scanning')
    if (!backs) setPages([])
    try {
      await window.printdock.startScan({
        source: cfg.source, color: cfg.color, dpi: cfg.dpi, area: cfg.area,
        intent: cfg.format === 'jpeg' && cfg.color === 'RGB24' ? 'Photo' : 'Document',
        region: region ? { x: Math.round(region.x * 2550), y: Math.round(region.y * 3508), w: Math.round(region.w * 2550), h: Math.round(region.h * 3508) } : undefined
      })
      await pending.current
      let got = batch.current
      if (cfg.removeBlank && got.length > 1) {
        const kept = got.filter((p) => !p.blank)
        if (kept.length < got.length) toast(`Removed ${got.length - kept.length} blank page${got.length - kept.length === 1 ? '' : 's'}`)
        got = kept
      }
      if (cfg.doubleSided && cfg.source === 'Feeder' && !backs) {
        setFronts(got)
        setPages(got)
        setPhase('flip')
        return
      }
      if (backs) {
        const merged = interleave(fronts, got)
        setPages(merged)
        setFronts([])
      } else {
        setPages(got)
      }
      setPhase('idle')
      if (cfg.afterScan !== 'review' && got.length) await save(cfg.afterScan === 'save-open', backs ? undefined : got)
    } catch (e) {
      setPhase('idle')
      toast(cleanError(e), 'crit')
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

  async function save(open: boolean, list = pages): Promise<void> {
    if (!cfg || !list.length) return
    setPhase('saving')
    try {
      const files = await window.printdock.saveScan({
        pages: list.map((p) => ({ jpeg: p.jpeg, width: p.width, height: p.height, dpi: p.dpi })),
        format: cfg.format, ocr: cfg.format === 'pdf' && cfg.ocr, folder: cfg.folder || settings!.scanFolder,
        fileName: fileName.trim() || 'Scan', open
      })
      setSaved(files)
      toast(files.length === 1 ? `Saved ${files[0].split(/[\\/]/).pop()}` : `Saved ${files.length} files`)
    } catch (e) {
      toast(cleanError(e), 'crit')
    } finally {
      setPhase('idle')
      setProgress(null)
    }
  }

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

  const canScan = !!status?.reachable && phase === 'idle' && !!cfg
  const sources = useMemo(() => [
    { value: 'Feeder' as const, label: 'Document feeder', disabled: !feederCaps && !!caps?.scanner },
    { value: 'Platen' as const, label: 'Glass' }
  ], [feederCaps, caps?.scanner])

  if (!cfg || !settings) return <div className="page"><p className="muted">Loading…</p></div>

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
            <div className={`notice ${status?.scanner?.adfLoaded ? 'ok' : ''}`}>
              {status?.scanner?.adfLoaded ? 'Pages detected in the feeder.' : `Put up to ${caps?.scanner?.feederCapacity || 35} pages face up in the feeder on top.`}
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
            <Toggle on={cfg.removeBlank} onChange={(v) => set('removeBlank', v)} label="Remove blank pages" />
            <Toggle on={cfg.autoStraighten} onChange={(v) => set('autoStraighten', v)} label="Straighten and turn pages upright" hint="Fixes crooked and upside-down pages" />
            <Toggle on={cfg.doubleSided && cfg.source === 'Feeder'} disabled={cfg.source !== 'Feeder'} onChange={(v) => set('doubleSided', v)} label="Double-sided pages" hint="Scans the fronts, then asks you to flip the stack" />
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
          {(phase === 'scanning' || phase === 'saving') && progress && (
            <div className="card row" style={{ justifyContent: 'space-between' }}>
              <span className="row"><Loader2 size={16} />{progress.message}</span>
              {phase === 'scanning' && <button className="btn" onClick={() => void window.printdock.cancelScan()}><X size={15} />Cancel</button>}
            </div>
          )}
          {phase === 'flip' && (
            <div className="card stack">
              <h2>Now the back sides</h2>
              <p className="muted" style={{ margin: 0 }}>{fronts.length} front{fronts.length === 1 ? '' : 's'} scanned. Take the stack from the output tray, turn it over without changing the order, put it back in the feeder, then continue.</p>
              <div className="row">
                <button className="btn primary" disabled={!status?.scanner?.adfLoaded} onClick={() => void startScan(true)}>Scan back sides</button>
                <button className="btn" onClick={() => { setPhase('idle'); setFronts([]) }}>Skip, fronts only</button>
                {!status?.scanner?.adfLoaded && <span className="small muted">Waiting for pages in the feeder…</span>}
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-head">
              <h2>{pages.length ? `${pages.length} page${pages.length === 1 ? '' : 's'}` : 'Scanned pages'}</h2>
              {pages.length > 0 && <button className="btn ghost" onClick={() => { setPages([]); setSaved([]) }}><Trash2 size={15} />Clear</button>}
            </div>
            {pages.length === 0 ? (
              <div className="empty"><ScanLine size={36} /><h3>No pages yet</h3><div className="small">Scanned pages show up here. You can rotate, crop, reorder or delete them before saving.</div></div>
            ) : (
              <div className="thumbs">
                {pages.map((p, i) => (
                  <div key={p.id} className={`thumb ${sel === p.id ? 'sel' : ''}`}>
                    <div className="img" onClick={() => setSel(p.id)}><img src={p.thumb} alt={`Page ${i + 1}`} /><span className="n">{i + 1}</span>{p.blank && <span className="flag pill warn">Blank?</span>}</div>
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
                <Field label="File name"><input className="input" value={fileName} onChange={(e) => setFileName(e.target.value)} /></Field>
                <Field label="Folder">
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <input className="input" value={cfg.folder || settings.scanFolder} readOnly />
                    <button className="btn icon" title="Change folder" onClick={async () => { const f = await window.printdock.pickFolder(cfg.folder || settings.scanFolder); if (f) set('folder', f) }}><FolderOpen size={16} /></button>
                  </div>
                </Field>
              </div>
              <div className="row">
                <button className="btn primary" disabled={phase !== 'idle'} onClick={() => void save(false)}>Save {cfg.format === 'pdf' ? 'PDF' : 'images'}</button>
                <button className="btn" disabled={phase !== 'idle'} onClick={() => void save(true)}>Save and open</button>
                {saved.length > 0 && (
                  <>
                    <span className="pill ok">Saved</span>
                    <button className="btn ghost" onClick={() => void window.printdock.showInFolder(saved[0])}><FolderOpen size={15} />Show in folder</button>
                    <button className="btn ghost" onClick={() => run(async () => { if (!(await window.printdock.copyFile(saved[0]))) throw new Error('Could not copy the file') }, 'File copied. Paste it into WhatsApp, Gmail or a folder.')}><Copy size={15} />Copy file to share</button>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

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

