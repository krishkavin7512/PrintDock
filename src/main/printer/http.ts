import http from 'node:http'
import { createReadStream } from 'node:fs'

export interface HttpResult {
  status: number
  headers: http.IncomingHttpHeaders
  body: Buffer
}

export interface HttpOptions {
  method?: string
  headers?: Record<string, string | number>
  /** Body parts, written in order. A string part is treated as a file path to stream. */
  body?: (Uint8Array | { file: string })[]
  timeoutMs?: number
  signal?: AbortSignal
  onUploadProgress?: (sent: number, total: number) => void
}

/** Small promise wrapper around node:http that can stream large print files. */
export function request(url: string, opts: HttpOptions = {}): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const parts = opts.body ?? []
    const req = http.request(url, {
      method: opts.method ?? 'GET',
      headers: opts.headers,
      timeout: opts.timeoutMs ?? 15000
    }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }))
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error(`The printer did not answer within ${Math.round((opts.timeoutMs ?? 15000) / 1000)} s`)))
    req.on('error', reject)
    opts.signal?.addEventListener('abort', () => req.destroy(new Error('Canceled')), { once: true })

    const total = Number(opts.headers?.['Content-Length'] ?? 0)
    let sent = 0
    const writeParts = async (): Promise<void> => {
      for (const p of parts) {
        if (p instanceof Uint8Array) {
          if (!req.write(p)) await new Promise((r) => req.once('drain', r))
          sent += p.length
          opts.onUploadProgress?.(sent, total)
        } else {
          await new Promise<void>((res2, rej2) => {
            const s = createReadStream(p.file, { highWaterMark: 1 << 20 })
            s.on('data', (c) => {
              sent += c.length
              opts.onUploadProgress?.(sent, total)
              if (!req.write(c)) { s.pause(); req.once('drain', () => s.resume()) }
            })
            s.on('end', () => res2())
            s.on('error', rej2)
          })
        }
      }
      req.end()
    }
    writeParts().catch((e) => req.destroy(e))
  })
}
