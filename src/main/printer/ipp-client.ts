import { statSync } from 'node:fs'
import { decodeResponse, encodeRequest, first, isSuccess, Op, STATUS_TEXT, type IppAttributes, type IppCollection, type IppResponse, type IppValue } from '@shared/ipp'
import { parseReasons } from '@shared/reasons'
import { parseMediaKeyword } from '@shared/media'
import type { Marker, PrinterCapabilities, PrinterState, PrinterStatus, PrintJobInfo, PrintOptions } from '@shared/types'
import { request } from './http'

export class IppError extends Error {
  constructor(message: string, readonly code: number) { super(message) }
}

const uri = (host: string): string => `ipp://${host}:631/ipp/print`
const endpoint = (host: string): string => `http://${host}:631/ipp/print`

async function call(host: string, operation: number, operationAttrs: Record<string, IppValue | IppValue[]>, jobAttrs?: Record<string, IppValue | IppValue[]>, timeoutMs = 8000): Promise<IppResponse> {
  const body = encodeRequest({ operation, operationAttrs: { 'printer-uri': uri(host), ...operationAttrs }, jobAttrs })
  const res = await request(endpoint(host), {
    method: 'POST',
    headers: { 'Content-Type': 'application/ipp', 'Content-Length': body.length },
    body: [body],
    timeoutMs
  })
  if (res.status !== 200) throw new IppError(`Printer answered HTTP ${res.status}`, res.status)
  const decoded = decodeResponse(new Uint8Array(res.body))
  if (!isSuccess(decoded.statusCode)) {
    const text = STATUS_TEXT[decoded.statusCode] ?? `0x${decoded.statusCode.toString(16)}`
    const msg = first<string>(decoded.operation, 'status-message', '')
    throw new IppError(`Printer refused the request (${text}${msg ? `: ${msg}` : ''})`, decoded.statusCode)
  }
  return decoded
}

const STATUS_ATTRS = [
  'printer-state', 'printer-state-reasons', 'printer-state-message', 'printer-is-accepting-jobs',
  'marker-names', 'marker-colors', 'marker-types', 'marker-levels', 'marker-low-levels', 'marker-high-levels',
  'media-ready', 'queued-job-count', 'printer-up-time', 'printer-make-and-model',
  'printer-firmware-string-version', 'pages-per-minute', 'pages-per-minute-color'
]

const STATE: Record<number, PrinterState> = { 3: 'idle', 4: 'printing', 5: 'stopped' }

function markersFrom(p: IppAttributes): Marker[] {
  const names = (p['marker-names'] ?? []) as string[]
  return names.map((name, i) => ({
    name: name.replace(/\(.*\)/, '').trim(),
    color: ((p['marker-colors'] ?? [])[i] as string) ?? '#888888',
    type: ((p['marker-types'] ?? [])[i] as string) ?? 'ink-cartridge',
    level: Number((p['marker-levels'] ?? [])[i] ?? -1),
    low: Number((p['marker-low-levels'] ?? [])[i] ?? 15),
    high: Number((p['marker-high-levels'] ?? [])[i] ?? 100)
  }))
}

export async function getStatus(host: string): Promise<PrinterStatus> {
  const r = await call(host, Op.GetPrinterAttributes, { 'requested-attributes': STATUS_ATTRS })
  const p = r.printer
  return {
    reachable: true,
    host,
    model: first(p, 'printer-make-and-model', 'Canon printer'),
    firmware: first(p, 'printer-firmware-string-version', ''),
    state: STATE[first<number>(p, 'printer-state', 0)] ?? 'unknown',
    reasons: parseReasons((p['printer-state-reasons'] ?? []) as string[]),
    markers: markersFrom(p),
    mediaReady: (p['media-ready'] ?? []) as string[],
    queuedJobs: first(p, 'queued-job-count', 0),
    upTimeSec: first(p, 'printer-up-time', 0),
    pagesPerMinute: first(p, 'pages-per-minute', 0),
    pagesPerMinuteColor: first(p, 'pages-per-minute-color', 0),
    scanner: null,
    updatedAt: Date.now()
  }
}

export async function getPrinterCapabilities(host: string): Promise<Omit<PrinterCapabilities, 'scanner'> & { sheetBack: string; marginsZero: boolean }> {
  const r = await call(host, Op.GetPrinterAttributes, { 'requested-attributes': ['all', 'media-col-database'] }, undefined, 12000)
  const p = r.printer
  const media = ((p['media-supported'] ?? []) as string[]).filter((m) => parseMediaKeyword(m) && !m.startsWith('custom_'))
  return {
    model: first(p, 'printer-make-and-model', 'Canon printer'),
    uuid: first(p, 'printer-uuid', ''),
    media,
    mediaDefault: first(p, 'media-default', 'iso_a4_210x297mm'),
    mediaTypes: (p['media-type-supported'] ?? []) as string[],
    colorModes: (p['print-color-mode-supported'] ?? []) as string[],
    sides: (p['sides-supported'] ?? []) as string[],
    qualities: (p['print-quality-supported'] ?? []) as number[],
    scaling: (p['print-scaling-supported'] ?? []) as string[],
    identifyActions: (p['identify-actions-supported'] ?? []) as string[],
    documentFormats: (p['document-format-supported'] ?? []) as string[],
    sheetBack: first(p, 'pwg-raster-document-sheet-back', 'normal'),
    marginsZero: ((p['media-top-margin-supported'] ?? []) as number[]).includes(0)
  }
}

const JOB_STATE: Record<number, PrintJobInfo['state']> = { 3: 'pending', 4: 'held', 5: 'processing', 6: 'stopped', 7: 'canceled', 8: 'aborted', 9: 'completed' }

export async function getJobs(host: string, which: 'completed' | 'not-completed', limit = 50): Promise<PrintJobInfo[]> {
  const r = await call(host, Op.GetJobs, {
    'which-jobs': which,
    limit,
    'requested-attributes': ['job-id', 'job-name', 'job-state', 'job-state-reasons', 'job-originating-user-name', 'job-impressions-completed', 'time-at-creation', 'time-at-completed', 'date-time-at-creation', 'date-time-at-completed']
  })
  // time-at-* values are printer up-time seconds; convert them with the printer clock.
  let upTime = 0
  try { upTime = first<number>((await call(host, Op.GetPrinterAttributes, { 'requested-attributes': ['printer-up-time'] })).printer, 'printer-up-time', 0) } catch { /* optional */ }
  const now = Date.now()
  const toMs = (t: number | null): number | null => (t && upTime ? now - (upTime - t) * 1000 : null)
  // Many printers never get their clock set and report 1970 dates; fall back to up-time maths then.
  const real = (d: Date | null): number | null => (d instanceof Date && d.getUTCFullYear() >= 2001 ? d.getTime() : null)
  return r.jobs.map((j) => {
    const created = first<Date | null>(j, 'date-time-at-creation', null)
    const completed = first<Date | null>(j, 'date-time-at-completed', null)
    return {
      id: first(j, 'job-id', 0),
      name: first(j, 'job-name', 'Untitled'),
      state: JOB_STATE[first<number>(j, 'job-state', 0)] ?? 'unknown',
      reasons: ((j['job-state-reasons'] ?? []) as string[]).filter((x) => x !== 'none'),
      user: first(j, 'job-originating-user-name', ''),
      impressions: first<number | null>(j, 'job-impressions-completed', null),
      createdAt: real(created) ?? toMs(first<number | null>(j, 'time-at-creation', null)),
      completedAt: real(completed) ?? toMs(first<number | null>(j, 'time-at-completed', null))
    }
  })
}

export async function cancelJob(host: string, jobId: number, user: string): Promise<void> {
  await call(host, Op.CancelJob, { 'job-id': jobId, 'requesting-user-name': user })
}

export async function identify(host: string, actions: string[]): Promise<void> {
  await call(host, Op.IdentifyPrinter, { 'identify-actions': actions, 'requesting-user-name': 'PrintDock' })
}

export function jobAttributes(o: PrintOptions, size: { widthHmm: number; heightHmm: number }): Record<string, IppValue | IppValue[]> {
  const mediaCol: IppCollection = {
    'media-size': { 'x-dimension': size.widthHmm, 'y-dimension': size.heightHmm },
    'media-type': o.mediaType
  }
  if (o.borderless) {
    Object.assign(mediaCol, { 'media-top-margin': 0, 'media-bottom-margin': 0, 'media-left-margin': 0, 'media-right-margin': 0 })
  }
  return {
    sides: o.sides,
    'print-color-mode': o.color,
    'print-quality': o.quality,
    'media-col': mediaCol
  }
}

/**
 * Sends a finished PWG raster file as a Print-Job. Copies are already baked
 * into the raster (so they are collated), so copies is never sent.
 */
export async function printRasterFile(host: string, file: string, jobName: string, user: string, options: PrintOptions, size: { widthHmm: number; heightHmm: number }, onProgress: (sent: number, total: number) => void, signal?: AbortSignal): Promise<number> {
  const header = encodeRequest({
    operation: Op.PrintJob,
    operationAttrs: {
      'printer-uri': uri(host),
      'requesting-user-name': user,
      'job-name': jobName.slice(0, 120),
      'document-format': 'image/pwg-raster'
    },
    jobAttrs: jobAttributes(options, size)
  })
  const total = header.length + statSync(file).size
  const res = await request(endpoint(host), {
    method: 'POST',
    headers: { 'Content-Type': 'application/ipp', 'Content-Length': total },
    body: [header, { file }],
    // The printer reads the upload as it prints, so a long job keeps the request open.
    timeoutMs: 10 * 60 * 1000,
    onUploadProgress: onProgress,
    signal
  })
  if (res.status !== 200) throw new IppError(`Printer answered HTTP ${res.status}`, res.status)
  const decoded = decodeResponse(new Uint8Array(res.body))
  if (!isSuccess(decoded.statusCode)) {
    const msg = first<string>(decoded.operation, 'status-message', '')
    throw new IppError(`The printer refused the job (${STATUS_TEXT[decoded.statusCode] ?? decoded.statusCode}${msg ? `: ${msg}` : ''})`, decoded.statusCode)
  }
  return first<number>(decoded.jobs[0] ?? {}, 'job-id', 0)
}
