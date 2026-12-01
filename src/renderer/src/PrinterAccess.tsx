import { useCallback, useEffect, useState } from 'react'
import { KeyRound, Loader2, LogOut } from 'lucide-react'
import type { PrinterLoginState } from '@shared/types'
import { cleanError } from './state'

/** Whether PrintDock can use the printer's password-protected pages. */
export function usePrinterLogin(): [PrinterLoginState | null, (s: PrinterLoginState) => void, () => void] {
  const [state, setState] = useState<PrinterLoginState | null>(null)
  const refresh = useCallback(() => { void window.printdock.printerLoginState().then(setState) }, [])
  useEffect(refresh, [refresh])
  return [state, setState, refresh]
}

/**
 * Password box for the printer's admin pages. The password goes straight to
 * PrintDock's background process, which keeps only its hash.
 */
export function PrinterLoginForm({ state, onChange, what }: { state: PrinterLoginState; onChange: (s: PrinterLoginState) => void; what: string }): React.JSX.Element {
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(state.error ?? null)

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onChange(await window.printdock.printerLogin(password, remember && state.canRemember))
      setPassword('')
    } catch (err) {
      setError(cleanError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" style={{ gap: 10 }} onSubmit={(e) => void submit(e)}>
      <p className="muted small" style={{ margin: 0 }}>{what} needs the printer's admin password. Unless someone changed it, it is the serial number on the sticker on the back of the printer.</p>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input className="input" type="password" autoComplete="off" placeholder="Printer password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Printer password" />
        <button className="btn primary" type="submit" disabled={busy || !password}>{busy ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}Log in</button>
      </div>
      {state.canRemember && (
        <label className="row small" style={{ gap: 8, cursor: 'pointer', flexWrap: 'nowrap' }}>
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Remember on this PC (saved encrypted, only for your Windows account)
        </label>
      )}
      {error && <div className="notice crit small">{error}</div>}
    </form>
  )
}

export function PrinterLoggedIn({ state, onChange }: { state: PrinterLoginState; onChange: (s: PrinterLoginState) => void }): React.JSX.Element {
  return (
    <div className="row small muted" style={{ justifyContent: 'space-between' }}>
      <span><KeyRound size={14} style={{ verticalAlign: -2, marginRight: 6 }} />{state.remembered ? 'Logged in to the printer (remembered on this PC)' : 'Logged in to the printer until PrintDock closes'}</span>
      <button className="btn ghost" type="button" onClick={() => void window.printdock.printerLogout().then(onChange)}><LogOut size={14} />Log out</button>
    </div>
  )
}
