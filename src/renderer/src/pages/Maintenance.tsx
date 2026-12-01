import { useState } from 'react'
import { AlertTriangle, BellRing, Droplets, ExternalLink, FileCheck2, Wrench } from 'lucide-react'
import { DEFAULT_PRINT_OPTIONS } from '@shared/defaults'
import { useAction, useApp } from '../state'
import { InkTanks, WasteBox } from '../components'
import { runPrint } from '../lib/printing'
import { testPages } from '../lib/testpage'

const STEPS = [
  { title: 'Faded or streaky prints?', body: 'Print a nozzle check first. If lines in the pattern are missing, run Cleaning, then check again.' },
  { title: 'Still missing after two cleanings?', body: 'Run Deep Cleaning once. It uses much more ink, so wait 24 hours before trying again.' },
  { title: 'Lines look jagged or doubled?', body: 'Run Print Head Alignment with A4 plain paper loaded.' },
  { title: 'Paper not feeding?', body: 'Run Roller Cleaning, with no paper in the rear tray for the first pass.' }
]

export function Maintenance(): React.JSX.Element {
  const { status, caps } = useApp()
  const [busy, run] = useAction()
  const [printing, setPrinting] = useState<string | null>(null)
  const waste = status?.markers.find((m) => m.type === 'waste-ink')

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
        <button className="btn" disabled={!status?.reachable || busy} onClick={() => run(() => window.printdock.identify(), 'The printer should beep now')}><BellRing size={16} />Find my printer</button>
      </div>

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="card stack">
          <h2>Print head and rollers</h2>
          <p className="muted small" style={{ margin: 0 }}>These run on the printer itself through Canon's own maintenance window, so nothing starts by accident.</p>
          <div className="row">
            <button className="btn primary" onClick={() => run(async () => { if (!(await window.printdock.openDriverMaintenance())) throw new Error("Canon's driver isn't installed on this PC") }, 'Opened Canon maintenance: choose the Maintenance tab')}><Wrench size={16} />Open Canon maintenance</button>
            <button className="btn" onClick={() => void window.printdock.openPrinterWebPage()}><ExternalLink size={16} />Printer's web page</button>
          </div>
          <div className="stack" style={{ gap: 10 }}>
            {STEPS.map((s) => <div key={s.title}><b>{s.title}</b><div className="small muted">{s.body}</div></div>)}
          </div>
        </section>

        <section className="card stack">
          <h2>Test page</h2>
          <p className="muted small" style={{ margin: 0 }}>One A4 sheet with every ink, a grey ramp, fine lines and English and Tamil text. The double-sided version prints a back side that shows whether duplex pages come out the right way up.</p>
          <div className="row">
            <button className="btn" disabled={!status?.reachable || busy} onClick={() => void printTest(false)}><FileCheck2 size={16} />Print test page</button>
            <button className="btn" disabled={!status?.reachable || busy} onClick={() => void printTest(true)}>Double-sided check (1 sheet)</button>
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
    </div>
  )
}
