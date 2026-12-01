import https from 'node:https'
import { createHash } from 'node:crypto'
import type { TLSSocket } from 'node:tls'

/**
 * Logged-in access to the printer's web interface ("Remote UI").
 *
 * How the printer does it (read from its own scripts):
 *  1. POST /rui/sendpw.cgi with NAMAE = sha256(password) and IDTYPE = 2.
 *     It answers with a session cookie (SCID) and a one-time token (SBID).
 *  2. POST /rui/index.html?page=PAGE_AAP with that SBID; the logged-in page
 *     carries a fresh SBID in <input id="SBID">, reused by every later call.
 *  3. Settings and maintenance are POSTs to /rui/<name>.cgi with form data
 *     plus SBID; replies are small XML documents (<RESULT>RW_OK</RESULT>...).
 *
 * The printer only offers this over HTTPS with a self-signed certificate.
 * The certificate's fingerprint is pinned on first login, and every request
 * checks it after the TLS handshake and before anything is sent.
 */

export type RuiErrorCode = 'bad-password' | 'locked' | 'session' | 'cert-changed' | 'refused' | 'network'

export class RuiError extends Error {
  constructor(message: string, readonly code: RuiErrorCode) { super(message) }
}

interface Reply { status: number; body: string; setCookies: string[] }

export const passwordHash = (password: string): string => createHash('sha256').update(password, 'utf8').digest('hex')

export class RuiSession {
  private cookies = new Map<string, string>()
  private sbid = ''
  /** SHA-256 fingerprint of the certificate seen on this session's connections. */
  fingerprint = ''

  constructor(readonly host: string, private pinned: string | null) {}

  get loggedIn(): boolean { return !!this.sbid }

  private request(method: 'GET' | 'POST', path: string, form?: string): Promise<Reply> {
    return new Promise((resolve, reject) => {
      const body = form ?? ''
      const req = https.request({
        host: this.host,
        port: 443,
        path,
        method,
        agent: false,
        // The printer's certificate is self-signed, so the normal check can't pass;
        // the pinned-fingerprint check below replaces it.
        rejectUnauthorized: false,
        headers: {
          ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } : {}),
          Accept: 'application/xml, text/html',
          Origin: `https://${this.host}`,
          Referer: `https://${this.host}/rui/index.html?page=PAGE_AAP`,
          ...(this.cookies.size ? { Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {})
        }
      }, (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), setCookies: [res.headers['set-cookie'] ?? []].flat() }))
        res.on('error', reject)
      })
      req.setTimeout(30000, () => req.destroy(new RuiError('The printer did not answer.', 'network')))
      req.on('error', (e) => reject(e instanceof RuiError ? e : new RuiError(`Couldn't reach the printer's secure page (${e.message}).`, 'network')))
      // Nothing (headers, password hash, session token) is written until the certificate checks out.
      req.on('socket', (sock) => {
        (sock as TLSSocket).once('secureConnect', () => {
          const fp = (sock as TLSSocket).getPeerCertificate()?.fingerprint256 ?? ''
          if (!fp || (this.pinned && fp !== this.pinned)) {
            req.destroy(new RuiError("The printer's security certificate has changed, so PrintDock stopped before sending anything. If the printer was reset, log out in Printer settings and log in again.", 'cert-changed'))
            return
          }
          this.fingerprint = fp
          if (body) req.write(body)
          req.end()
        })
      })
    })
  }

  private absorb(r: Reply): void {
    for (const c of r.setCookies) {
      const m = /^([^=;]+)=([^;]*)/.exec(c)
      if (m) this.cookies.set(m[1].trim(), m[2])
    }
  }

  /** Logs in with sha256(password). Returns the certificate fingerprint to pin. */
  async login(hash: string): Promise<string> {
    this.cookies.clear()
    this.sbid = ''
    this.absorb(await this.request('GET', '/rui/login_manager.html?page=PAGE_AAP'))
    const r = await this.request('POST', '/rui/sendpw.cgi?page=PAGE_AAP', `NAMAE=${hash}&IDTYPE=2`)
    this.absorb(r)
    const first = /name="SBID" value="([^"]+)"/.exec(r.body)?.[1]
    if (!first) {
      if (/lock/i.test(r.body)) throw new RuiError('The printer has paused logins after too many attempts. Wait a few minutes and try again.', 'locked')
      throw new RuiError("The printer didn't accept that password.", 'bad-password')
    }
    const page = await this.request('POST', '/rui/index.html?page=PAGE_AAP', `SBID=${first}`)
    this.absorb(page)
    const m = /id="SBID"[^>]*value="([^"]+)"|value="([^"]+)"[^>]*id="SBID"/.exec(page.body)
    this.sbid = m?.[1] ?? m?.[2] ?? ''
    if (!this.sbid) throw new RuiError('Logged in, but the printer did not open its settings page.', 'session')
    this.pinned = this.fingerprint
    return this.fingerprint
  }

  /** POSTs to /rui/<cgi> with the session token and returns the XML reply. */
  async call(cgi: string, data = ''): Promise<string> {
    if (!this.sbid) throw new RuiError('Not logged in to the printer.', 'session')
    const r = await this.request('POST', `/rui/${cgi}`, `${data ? `${data}&` : ''}SBID=${this.sbid}`)
    this.absorb(r)
    if (r.status !== 200 || /<SES_ERR_URL>/.test(r.body) || !/<RESULT>|<getJobState>/.test(r.body)) {
      this.sbid = ''
      throw new RuiError('The printer ended the session.', 'session')
    }
    return r.body
  }

  async logout(): Promise<void> {
    if (this.sbid) await this.call('delete_session.cgi', 'GETINFO=0').catch(() => undefined)
    this.sbid = ''
    this.cookies.clear()
  }
}

/* ------------------------------------------------------------------ XML helpers */

export const xmlTag = (xml: string, tag: string): string | null => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1] ?? null
export const resultOf = (xml: string): string => xmlTag(xml, 'RESULT') ?? ''
