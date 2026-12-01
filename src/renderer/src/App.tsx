import { useEffect, useState } from 'react'
import { Activity, BarChart3, Home as HomeIcon, ListOrdered, Printer, ScanLine, Settings as SettingsIcon, Wrench } from 'lucide-react'
import { AppProvider, useApp, type Page } from './state'
import { StatusPill } from './components'
import icon from './assets/icon.png'
import { Home } from './pages/Home'
import { Scan } from './pages/Scan'
import { Print } from './pages/Print'
import { Jobs } from './pages/Jobs'
import { Maintenance } from './pages/Maintenance'
import { PrinterPage } from './pages/PrinterPage'
import { Stats } from './pages/Stats'
import { Settings } from './pages/Settings'

const NAV: { id: Page; label: string; icon: React.JSX.Element }[] = [
  { id: 'home', label: 'Home', icon: <HomeIcon size={18} /> },
  { id: 'scan', label: 'Scan', icon: <ScanLine size={18} /> },
  { id: 'print', label: 'Print', icon: <Printer size={18} /> },
  { id: 'jobs', label: 'Jobs & history', icon: <ListOrdered size={18} /> },
  { id: 'maintenance', label: 'Maintenance', icon: <Wrench size={18} /> },
  { id: 'printer', label: 'Printer settings', icon: <Activity size={18} /> },
  { id: 'stats', label: 'Usage & ink', icon: <BarChart3 size={18} /> },
  { id: 'settings', label: 'App settings', icon: <SettingsIcon size={18} /> }
]

/** Pages that hold work in progress (scanned pages, open files, running jobs) stay alive when you switch tabs. */
const KEEP_ALIVE: Page[] = ['scan', 'print']

function Shell(): React.JSX.Element {
  const { page, go, status, toasts } = useApp()
  const problems = status?.reasons.filter((r) => r.severity === 'error').length ?? 0
  const [visited, setVisited] = useState<Page[]>([])
  useEffect(() => { if (KEEP_ALIVE.includes(page)) setVisited((v) => (v.includes(page) ? v : [...v, page])) }, [page])
  return (
    <div className="app">
      <header className="titlebar">
        <span className="brand"><img src={icon} alt="" />PrintDock</span>
        <span className="faint small">Canon PIXMA G4780</span>
        <StatusPill status={status} />
      </header>
      <nav className="sidebar" aria-label="Sections">
        {NAV.map((n) => (
          <button key={n.id} className={`nav ${page === n.id ? 'active' : ''}`} onClick={() => go(n.id)} aria-current={page === n.id ? 'page' : undefined}>
            {n.icon}{n.label}
            {n.id === 'home' && problems > 0 && <span className="badge">{problems}</span>}
          </button>
        ))}
        <div className="spacer" />
        <div className="who">Signed in as <b>{window.printdock.user}</b><br />PrintDock {window.printdock.version}</div>
      </nav>
      <main className="content">
        {page === 'home' && <Home />}
        {(page === 'scan' || visited.includes('scan')) && <div hidden={page !== 'scan'}><Scan /></div>}
        {(page === 'print' || visited.includes('print')) && <div hidden={page !== 'print'}><Print /></div>}
        {page === 'jobs' && <Jobs />}
        {page === 'maintenance' && <Maintenance />}
        {page === 'printer' && <PrinterPage />}
        {page === 'stats' && <Stats />}
        {page === 'settings' && <Settings />}
      </main>
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.tone ?? ''}`}>{t.text}</div>)}
      </div>
    </div>
  )
}

export function App(): React.JSX.Element {
  return <AppProvider><Shell /></AppProvider>
}
