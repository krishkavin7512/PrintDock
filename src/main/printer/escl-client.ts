import { buildScanSettings, parseCapabilities, parseStatus, type EsclCapabilities, type EsclScanRequest, type EsclStatus } from '@shared/escl'
import { request } from './http'

const base = (host: string): string => `http://${host}/eSCL`

export async function getScannerCapabilities(host: string): Promise<EsclCapabilities> {
  const r = await request(`${base(host)}/ScannerCapabilities`, { timeoutMs: 8000 })
  if (r.status !== 200) throw new Error(`Scanner answered HTTP ${r.status}`)
  return parseCapabilities(r.body.toString('utf8'))
}

export async function getScannerStatus(host: string): Promise<EsclStatus> {
  const r = await request(`${base(host)}/ScannerStatus`, { timeoutMs: 5000 })
  if (r.status !== 200) throw new Error(`Scanner answered HTTP ${r.status}`)
  return parseStatus(r.body.toString('utf8'))
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export interface ScanCallbacks {
  onStarted?: () => void
  onPage: (jpeg: Buffer, index: number) => void
  onWaiting?: (index: number) => void
}

/**
 * Runs one eSCL scan job and delivers each page as it arrives. The feeder
 * returns pages until NextDocument answers 404; the glass returns one page.
 */
export async function scan(host: string, req: EsclScanRequest, cb: ScanCallbacks, signal: AbortSignal): Promise<number> {
  const xml = buildScanSettings(req)
  let jobUrl = ''
  for (let attempt = 0; attempt < 10; attempt++) {
    const r = await request(`${base(host)}/ScanJobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml', 'Content-Length': Buffer.byteLength(xml) },
      body: [new TextEncoder().encode(xml)],
      timeoutMs: 20000,
      signal
    })
    if (r.status === 201) {
      const loc = String(r.headers.location ?? '')
      jobUrl = loc.startsWith('http') ? loc : `http://${host}${loc.startsWith('/') ? '' : '/'}${loc}`
      break
    }
    if (r.status === 503) { await sleep(2000); continue } // busy: printing or another scan
    if (r.status === 409) throw new Error(req.source === 'Feeder' ? 'The feeder is empty. Put the pages face up in the document feeder.' : 'The scanner is busy. Try again in a moment.')
    throw new Error(`The scanner refused the job (HTTP ${r.status}). ${r.body.toString('utf8').slice(0, 120)}`)
  }
  if (!jobUrl) throw new Error('The scanner stayed busy. Try again when it is idle.')
  cb.onStarted?.()

  const cancel = (): void => { void request(jobUrl, { method: 'DELETE', timeoutMs: 5000 }).catch(() => undefined) }
  signal.addEventListener('abort', cancel, { once: true })

  let pages = 0
  let busy = 0
  try {
    for (;;) {
      if (signal.aborted) throw new Error('Canceled')
      cb.onWaiting?.(pages)
      const r = await request(`${jobUrl}/NextDocument`, { timeoutMs: 180000, signal })
      if (r.status === 200) {
        busy = 0
        cb.onPage(r.body, pages)
        pages++
        if (req.source === 'Platen') {
          // Some firmware needs the follow-up 404 before it frees the job.
          await request(`${jobUrl}/NextDocument`, { timeoutMs: 15000 }).catch(() => undefined)
          break
        }
        continue
      }
      if (r.status === 404 || r.status === 410) break
      if (r.status === 503 && busy++ < 60) { await sleep(1000); continue }
      if (r.status === 409 && pages === 0) throw new Error('The feeder is empty. Put the pages face up in the document feeder.')
      throw new Error(`Scanning stopped (HTTP ${r.status}).`)
    }
  } finally {
    signal.removeEventListener('abort', cancel)
  }
  return pages
}
