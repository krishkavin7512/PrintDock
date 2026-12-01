import { useEffect, useMemo, useState } from 'react'
import { FileText, FolderOpen, ListOrdered, Printer, RefreshCw, ScanLine, Trash2, X } from 'lucide-react'
import type { HistoryEntry, PrintJobInfo } from '@shared/types'
import { useAction, useApp } from '../state'
import { Empty, Seg, timeAgo } from '../components'

const STATE_LABEL: Record<PrintJobInfo['state'], [string, string]> = {
  pending: ['Waiting', 'accent'], held: ['Held', 'warn'], processing: ['Printing', 'accent'], stopped: ['Stopped', 'crit'],
  canceled: ['Canceled', ''], aborted: ['Failed', 'crit'], completed: ['Done', 'ok'], unknown: ['Unknown', '']
}

export function Jobs(): React.JSX.Element {
  const { status, queueFiles } = useApp()
  const [active, setActive] = useState<PrintJobInfo[]>([])
  const [done, setDone] = useState<PrintJobInfo[]>([])
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [filter, setFilter] = useState<'all' | 'print' | 'scan'>('all')
  const [busy, run] = useAction()

  const loadQueue = async (): Promise<void> => {
    try {
      setActive(await window.printdock.jobs('not-completed'))
      setDone(await window.printdock.jobs('completed'))
    } catch { /* offline: keep the last list */ }
  }
  const loadHistory = (): void => void window.printdock.history().then(setHistory)

  useEffect(() => {
    void loadQueue(); loadHistory()
    const t = setInterval(() => void loadQueue(), 3000)
    const off = window.printdock.on('history', loadHistory)
    return () => { clearInterval(t); off() }
  }, [])

  const rows = useMemo(() => history.filter((h) => filter === 'all' || h.kind === filter), [history, filter])

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Jobs & history</h1><p>What the printer is doing now, and everything printed or scanned from this PC.</p></div>
        <button className="btn" onClick={() => void loadQueue()}><RefreshCw size={15} />Refresh</button>
      </div>

      <section className="card">
        <div className="card-head"><h2>Printer queue</h2><span className="muted small">All computers and phones</span></div>
        {active.length === 0 ? (
          <Empty icon={<ListOrdered size={32} />} title={status?.reachable ? 'Nothing waiting to print' : 'The printer is offline'} />
        ) : (
          <table className="list">
            <thead><tr><th>Document</th><th>From</th><th>Status</th><th>Sent</th><th /></tr></thead>
            <tbody>
              {active.map((j) => (
                <tr key={j.id}>
                  <td>{j.name}</td>
                  <td className="muted">{j.user || '–'}</td>
                  <td><span className={`pill ${STATE_LABEL[j.state][1]}`}>{STATE_LABEL[j.state][0]}</span> {j.reasons.length > 0 && <span className="small muted">{j.reasons.join(', ')}</span>}</td>
                  <td className="muted">{timeAgo(j.createdAt)}</td>
                  <td style={{ textAlign: 'right' }}><button className="btn danger" disabled={busy} onClick={() => run(async () => { await window.printdock.cancelJob(j.id); await loadQueue() }, 'Job canceled')}><X size={15} />Cancel</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {done.length > 0 && (
          <>
            <div className="divider" style={{ margin: '14px 0 8px' }} />
            <span className="label">Recently finished at the printer</span>
            <table className="list"><tbody>
              {done.slice(0, 8).map((j) => (
                <tr key={j.id}><td>{j.name}</td><td className="muted">{j.user}</td><td><span className={`pill ${STATE_LABEL[j.state][1]}`}>{STATE_LABEL[j.state][0]}</span></td><td className="muted">{timeAgo(j.completedAt ?? j.createdAt)}</td></tr>
              ))}
            </tbody></table>
          </>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>History on this PC</h2>
          <div className="row">
            <Seg value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'print', label: 'Prints' }, { value: 'scan', label: 'Scans' }]} />
            {history.length > 0 && <button className="btn ghost" onClick={() => run(async () => { await window.printdock.clearHistory(); loadHistory() }, 'History cleared')}><Trash2 size={15} />Clear</button>}
          </div>
        </div>
        {rows.length === 0 ? (
          <Empty icon={<FileText size={32} />} title="No history yet" />
        ) : (
          <table className="list">
            <thead><tr><th /><th>Name</th><th>Pages</th><th>Result</th><th>When</th><th /></tr></thead>
            <tbody>
              {rows.slice(0, 200).map((h) => (
                <tr key={h.id}>
                  <td style={{ width: 28 }}>{h.kind === 'scan' ? <ScanLine size={16} /> : <Printer size={16} />}</td>
                  <td>{h.title}{h.options?.sides && h.options.sides !== 'one-sided' && <span className="pill" style={{ marginLeft: 8 }}>double-sided</span>}{h.color === false && <span className="pill" style={{ marginLeft: 8 }}>B&W</span>}</td>
                  <td className="num">{h.pages}</td>
                  <td><span className={`pill ${h.status === 'ok' ? 'ok' : h.status === 'failed' ? 'crit' : h.status === 'pending' ? 'accent' : ''}`}>{h.status === 'ok' ? (h.kind === 'scan' ? 'Saved' : 'Printed') : h.status === 'pending' ? 'Printing' : h.status === 'failed' ? 'Failed' : 'Canceled'}</span></td>
                  <td className="muted" title={new Date(h.at).toLocaleString()}>{timeAgo(h.at)}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {h.file && !h.file.includes(', ') && <button className="btn ghost icon" title="Show in folder" onClick={() => void window.printdock.showInFolder(h.file!)}><FolderOpen size={15} /></button>}
                    {h.kind === 'scan' && h.file && <button className="btn ghost" onClick={() => void window.printdock.openPath(h.file!)}>Open</button>}
                    {h.kind === 'print' && h.file && !h.file.includes(', ') && <button className="btn ghost" onClick={() => queueFiles([h.file!])}>Reprint</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
