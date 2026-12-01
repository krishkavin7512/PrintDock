import { useEffect, useState } from 'react'
import { AlertTriangle, BellRing, CheckCircle2, Droplet, Droplets, ExternalLink, FileCheck2, Loader2, Wrench, XCircle } from 'lucide-react'
import type { PrinterJobResult } from '@shared/types'
import { DEFAULT_PRINT_OPTIONS } from '@shared/defaults'
import { cleanError, useAction, useApp } from '../state'
import { InkTanks, Modal, WasteBox } from '../components'
import { runPrint } from '../lib/printing'
import { testPages } from '../lib/testpage'
import { FLOWS, type Flow } from '../lib/maintenance'
import { PrinterLoggedIn, PrinterLoginForm, usePrinterLogin } from '../PrinterAccess'

const INK_LABEL = { none: 'No ink', little: 'Uses a little ink', some: 'Uses some ink', lots: 'Uses a lot of ink' } as const

export function Maintenance(): React.JSX.Element {
  const { status, caps } = useApp()
  const [busy, run] = useAction()
  const [printing, setPrinting] = useState<string | null>(null)
  const [login, setLogin] = usePrinterLogin()
  const [flow, setFlow] = useState<Flow | null>(null)
  const waste = status?.markers.find((m) => m.type === 'waste-ink')
  const online = !!status?.reachable

  const printTest = (doubleSided: boolean): Promise<unknown> => run(async () => {
    if (!caps) throw new Error('Still connecting to the printer')
    const ac = new AbortController()
    try {
      await runPrint({
        jobName: doubleSided ? 'PrintDock double-sided check' : 'PrintDock test page',
        source: 'PrintDock test page',
        pages: testPages('Canon PIXMA G4780', doubleSided),
        options: { ...DEFAULT_PRINT_OPTIONS, media: 'iso_a4_210x297mm', sides: doubleSided ? 'two-sided-long-edge' : 'one-sided' },
        sheetBack: caps.sheetBack
      }, (p) => setPrinting(p.stage === 'rendering' ? `Preparing page ${p.page} of ${p.total}…` : 'Sending to the printer…'), ac.signal)
    } finally {
      setPrinting(null)
    }
  }, doubleSided ? 'Sent: check that the back is the same way up as the front' : 'Test page sent')

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Maintenance</h1><p>Keep prints sharp. Cleaning uses ink, so run it only when a nozzle check shows gaps.</p></div>
        <button className="btn" disabled={!online || busy} onClick={() => run(() => window.printdock.identify(), 'The printer should beep now')}><BellRing size={16} />Find my printer</button>
      </div>

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="card stack">
          <h2>Print head and rollers</h2>
          {login && !login.loggedIn && <PrinterLoginForm state={login} onChange={setLogin} what="Running maintenance from PrintDock" />}
          {login?.loggedIn && (
            <>
              <div className="maint-list">
                {FLOWS.map((f) => (
                  <button key={f.id} type="button" className="maint-item" disabled={!online || !!flow} onClick={() => setFlow(f)}>
                    <span className="maint-title">{f.title}</span>
                    <span className="small muted">{f.summary}</span>
                    <span className="maint-tags small">
                      <span className={`tag ${f.ink === 'lots' ? 'warn' : ''}`}>{f.ink === 'none' ? <Droplet size={12} /> : <Droplets size={12} />}{INK_LABEL[f.ink]}</span>
                      {f.paper && <span className="tag">{f.paper}</span>}
                    </span>
                  </button>
                ))}
              </div>
              {!online && <div className="notice warn small"><AlertTriangle size={16} /><div>The printer is off or not on the network. Switch it on to run maintenance.</div></div>}
              <PrinterLoggedIn state={login} onChange={setLogin} />
            </>
          )}
          <div className="row small">
            <span className="muted">Fallbacks:</span>
            <button className="btn ghost" onClick={() => run(async () => { if (!(await window.printdock.openDriverMaintenance())) throw new Error("Canon's driver isn't installed on this PC") }, 'Opened Canon maintenance: choose the Maintenance tab')}><Wrench size={14} />Canon's maintenance window</button>
            <button className="btn ghost" onClick={() => void window.printdock.openPrinterWebPage()}><ExternalLink size={14} />Printer's web page</button>
          </div>
        </section>

        <section className="card stack">
          <h2>Test page</h2>
          <p className="muted small" style={{ margin: 0 }}>One A4 sheet with every ink, a grey ramp, fine lines and English and Tamil text. The double-sided version prints a back side that shows whether duplex pages come out the right way up.</p>
          <div className="row">
            <button className="btn" disabled={!online || busy} onClick={() => void printTest(false)}><FileCheck2 size={16} />Print test page</button>
            <button className="btn" disabled={!online || busy} onClick={() => void printTest(true)}>Double-sided check (1 sheet)</button>
          </div>
          {printing && <span className="small muted">{printing}</span>}
        </section>

        <section className="card stack">
          <h2>Ink & maintenance cartridge</h2>
          <div className="row" style={{ justifyContent: 'center' }}><InkTanks markers={status?.markers ?? []} height={110} /></div>
          <WasteBox marker={waste} />
          <div className="notice"><Droplets size={18} /><div className="small">The levels are the printer's estimate. Refill a tank when the ink is near the lower line, with the matching Canon ink bottle. The maintenance cartridge for this printer is the <b>MC-G07</b>.</div></div>
          {status?.reasons.filter((r) => r.keyword.startsWith('marker')).map((r) => <div key={r.keyword} className="notice warn"><AlertTriangle size={18} /><div>{r.message}</div></div>)}
        </section>
      </div>

      {flow && <FlowRunner flow={flow} onClose={() => setFlow(null)} onLoggedOut={() => window.printdock.printerLoginState().then(setLogin)} />}
    </div>
  )
}

type Phase =
  | { kind: 'confirm'; text: string; button: string }
  | { kind: 'ask'; text: string }
  | { kind: 'running'; doing: string; attention?: string }
  | { kind: 'done' }
  | { kind: 'failed'; message: string }
  | { kind: 'cancelled' }

/** Walks through one maintenance task: user steps, then printer jobs, one at a time. */
function FlowRunner({ flow, onClose, onLoggedOut }: { flow: Flow; onClose: () => void; onLoggedOut: () => void }): React.JSX.Element {
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<Phase>(() => toPhase(flow, 0))
  const [cancelling, setCancelling] = useState(false)

  useEffect(() => window.printdock.on('printer-job', (p) => {
    setPhase((ph) => (ph.kind === 'running' ? { ...ph, attention: p.state === 'attention' ? p.message : undefined } : ph))
  }), [])

  const next = (from: number): void => {
    const i = from + 1
    if (i >= flow.steps.length) { setPhase({ kind: 'done' }); return }
    setIndex(i)
    const step = flow.steps[i]
    if (step.type === 'job') void runJob(i)
    else setPhase(toPhase(flow, i))
  }

  const runJob = async (i: number): Promise<void> => {
    const step = flow.steps[i]
    if (step.type !== 'job') return
    setPhase({ kind: 'running', doing: step.doing })
    let r: PrinterJobResult
    try {
      r = await window.printdock.runPrinterJob(step.cgi)
    } catch (e) {
      setPhase({ kind: 'failed', message: cleanError(e) })
      onLoggedOut()
      return
    }
    if (r.outcome === 'done') next(i)
    else if (r.outcome === 'cancelled') setPhase({ kind: 'cancelled' })
    else setPhase({ kind: 'failed', message: r.message ?? 'The printer reported a problem. Check its screen.' })
  }

  const cancel = async (): Promise<void> => {
    setCancelling(true)
    try { await window.printdock.cancelPrinterJob() } catch { /* the job may have just finished */ }
    setCancelling(false)
  }

  const answerNo = async (): Promise<void> => {
    await cancel()
    setPhase({ kind: 'cancelled' })
  }

  const running = phase.kind === 'running'
  const jobsTotal = flow.steps.filter((s) => s.type === 'job').length
  const jobNo = flow.steps.slice(0, index + 1).filter((s) => s.type === 'job').length

  return (
    <Modal title={flow.title} onClose={() => { if (!running) onClose() }}>
      {phase.kind === 'confirm' && (
        <>
          <p style={{ margin: 0 }}>{phase.text}</p>
          {flow.ink === 'lots' && index === 0 && <div className="notice warn small"><AlertTriangle size={16} /><div>This uses a lot of ink.</div></div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={onClose}>Not now</button>
            <button className="btn primary" onClick={() => next(index)}>{phase.button}</button>
          </div>
        </>
      )}
      {phase.kind === 'ask' && (
        <>
          <p style={{ margin: 0 }}>{phase.text}</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => void answerNo()} disabled={cancelling}>No, stop</button>
            <button className="btn primary" onClick={() => next(index)}>Yes</button>
          </div>
        </>
      )}
      {phase.kind === 'running' && (
        <>
          <div className="row"><Loader2 size={18} className="spin" /><span>{phase.doing}</span></div>
          {jobsTotal > 1 && <span className="small muted">Step {jobNo} of {jobsTotal}. Keep the printer on until it finishes.</span>}
          {phase.attention && <div className="notice warn small"><AlertTriangle size={16} /><div>{phase.attention}</div></div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn danger" onClick={() => void cancel()} disabled={cancelling}>{cancelling ? 'Cancelling…' : 'Cancel'}</button>
          </div>
        </>
      )}
      {phase.kind === 'done' && (
        <>
          <div className="notice ok"><CheckCircle2 size={18} /><div>{flow.done}</div></div>
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary" onClick={onClose}>Close</button></div>
        </>
      )}
      {phase.kind === 'failed' && (
        <>
          <div className="notice crit"><XCircle size={18} /><div>{phase.message}</div></div>
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Close</button></div>
        </>
      )}
      {phase.kind === 'cancelled' && (
        <>
          <div className="notice"><XCircle size={18} /><div>Stopped. Nothing else will run.</div></div>
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Close</button></div>
        </>
      )}
    </Modal>
  )
}

function toPhase(flow: Flow, i: number): Phase {
  const s = flow.steps[i]
  if (s.type === 'confirm') return { kind: 'confirm', text: s.text, button: s.button }
  if (s.type === 'ask') return { kind: 'ask', text: s.text }
  return { kind: 'running', doing: s.doing }
}
