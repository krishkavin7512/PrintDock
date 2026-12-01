import { createWriteStream, promises as fs, type WriteStream } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { PWG_SYNC } from '@shared/pwg'
import type { PrintOptions } from '@shared/types'
import type { PrintShape } from '@shared/estimate'
import { getJobs, printRasterFile } from '../printer/ipp-client'
import { addHistory, addTiming, currentUser, patchHistory } from '../store'

export interface PrintBegin {
  jobName: string
  options: PrintOptions
  /** Sheets' faces in the raster, including copies and blank backs. */
  rasterPages: number
  /** Pages of the source document that were printed (for history). */
  documentPages: number
  source: string
  size: { widthHmm: number; heightHmm: number }
  /** What the time estimate was based on, so the real duration can correct it. */
  shape?: PrintShape
}

export interface PrintProgress {
  token: string
  phase: 'receiving' | 'sending' | 'queued' | 'printing' | 'done' | 'error' | 'canceled'
  sent?: number
  total?: number
  jobId?: number
  message?: string
}

interface Pending {
  file: string
  stream: WriteStream
  begin: PrintBegin
  controller: AbortController
  startedAt: number
}

const pending = new Map<string, Pending>()

export function beginPrint(b: PrintBegin): string {
  const token = randomBytes(6).toString('hex')
  const file = join(tmpdir(), `printdock-${token}.pwg`)
  const stream = createWriteStream(file)
  stream.write(PWG_SYNC)
  pending.set(token, { file, stream, begin: b, controller: new AbortController(), startedAt: Date.now() })
  return token
}

export async function appendPrint(token: string, chunk: Uint8Array): Promise<void> {
  const p = pending.get(token)
  if (!p) throw new Error('This print job was canceled.')
  if (!p.stream.write(chunk)) await new Promise((r) => p.stream.once('drain', r))
}

export async function abortPrint(token: string): Promise<void> {
  const p = pending.get(token)
  if (!p) return
  pending.delete(token)
  p.controller.abort()
  p.stream.destroy()
  await fs.rm(p.file, { force: true })
}

/** Closes the raster file, sends it to the printer and follows the job until it finishes. */
export async function finishPrint(token: string, host: string, emit: (p: PrintProgress) => void, onDone: (ok: boolean, title: string) => void): Promise<number> {
  const p = pending.get(token)
  if (!p) throw new Error('This print job was canceled.')
  await new Promise<void>((r) => p.stream.end(r))
  const { begin } = p
  const entry = await addHistory({
    kind: 'print', title: begin.jobName, pages: begin.documentPages * Math.max(1, begin.options.copies),
    color: begin.options.color === 'color', status: 'pending', file: begin.source, options: begin.options
  })
  try {
    emit({ token, phase: 'sending', sent: 0 })
    const jobId = await printRasterFile(host, p.file, begin.jobName, currentUser(), begin.options, begin.size,
      (sent, total) => emit({ token, phase: 'sending', sent, total }), p.controller.signal)
    await patchHistory(entry.id, { jobId })
    emit({ token, phase: 'queued', jobId })
    const { startedAt } = p
    void follow(host, jobId, token, emit).then(async (final) => {
      await patchHistory(entry.id, { status: final === 'completed' ? 'ok' : final === 'canceled' ? 'canceled' : 'failed' })
      if (final === 'completed' && begin.shape) {
        await addTiming({ kind: 'print', shape: begin.shape, seconds: (Date.now() - startedAt) / 1000, at: Date.now() })
      }
      onDone(final === 'completed', begin.jobName)
    })
    return jobId
  } catch (e) {
    const canceled = p.controller.signal.aborted
    await patchHistory(entry.id, { status: canceled ? 'canceled' : 'failed' })
    emit({ token, phase: canceled ? 'canceled' : 'error', message: (e as Error).message })
    throw e
  } finally {
    pending.delete(token)
    await fs.rm(p.file, { force: true }).catch(() => undefined)
  }
}

/** Polls the job until it leaves the printer's active list. */
async function follow(host: string, jobId: number, token: string, emit: (p: PrintProgress) => void): Promise<'completed' | 'canceled' | 'aborted'> {
  const started = Date.now()
  while (Date.now() - started < 30 * 60 * 1000) {
    await new Promise((r) => setTimeout(r, 3000))
    try {
      const active = await getJobs(host, 'not-completed', 20)
      const mine = active.find((j) => j.id === jobId)
      if (mine) {
        emit({ token, phase: mine.state === 'processing' ? 'printing' : 'queued', jobId, message: mine.reasons.join(', ') })
        continue
      }
      const done = await getJobs(host, 'completed', 20).catch(() => [])
      const final = done.find((j) => j.id === jobId)?.state
      const result = final === 'canceled' ? 'canceled' : final === 'aborted' ? 'aborted' : 'completed'
      emit({ token, phase: result === 'completed' ? 'done' : result === 'canceled' ? 'canceled' : 'error', jobId, message: result === 'aborted' ? 'The printer stopped this job.' : undefined })
      return result
    } catch { /* printer busy or briefly unreachable: keep waiting */ }
  }
  emit({ token, phase: 'done', jobId })
  return 'completed'
}
