import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { AppSettings, PrinterStatus } from '@shared/types'
import type { CapabilitiesWithRaster } from '../../preload/api'

export type Page = 'home' | 'scan' | 'print' | 'jobs' | 'maintenance' | 'printer' | 'stats' | 'settings'

interface Toast { id: number; text: string; tone?: 'crit' }

interface Ctx {
  status: PrinterStatus | null
  caps: CapabilitiesWithRaster | null
  settings: AppSettings | null
  saveSettings: (patch: Partial<AppSettings>) => Promise<void>
  page: Page
  go: (p: Page, intent?: string) => void
  intent: string | null
  clearIntent: () => void
  toast: (text: string, tone?: 'crit') => void
  toasts: Toast[]
  /** Files queued for the Print screen (from tray, drag-and-drop or "Open with"). */
  pendingFiles: string[]
  takePendingFiles: () => string[]
  queueFiles: (paths: string[]) => void
}

const AppCtx = createContext<Ctx | null>(null)

export function AppProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const api = window.printdock
  const [status, setStatus] = useState<PrinterStatus | null>(null)
  const [caps, setCaps] = useState<CapabilitiesWithRaster | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [page, setPage] = useState<Page>('home')
  const [intent, setIntent] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [pendingFiles, setPendingFiles] = useState<string[]>([])
  const nextId = useRef(1)

  useEffect(() => {
    void api.status().then(setStatus)
    void api.capabilities().then((c) => c && setCaps(c))
    void api.settings().then(setSettings)
    const offs = [
      api.on('status', setStatus),
      api.on('capabilities', setCaps),
      api.on('navigate', (p) => {
        const [pg, it] = p.split(':')
        setPage(pg as Page)
        setIntent(it ?? null)
      }),
      api.on('open-files', (paths) => { setPendingFiles((f) => [...f, ...paths]); setPage('print') })
    ]
    return () => offs.forEach((o) => o())
  }, [api])

  useEffect(() => {
    if (!settings) return
    if (settings.theme === 'system') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', settings.theme)
  }, [settings])

  const toast = useCallback((text: string, tone?: 'crit') => {
    const id = nextId.current++
    setToasts((t) => [...t, { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone ? 7000 : 3500)
  }, [])

  const saveSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings(await api.saveSettings(patch))
  }, [api])

  const value: Ctx = {
    status, caps, settings, saveSettings, page, intent, toast, toasts, pendingFiles,
    go: (p, it) => { setPage(p); setIntent(it ?? null) },
    clearIntent: () => setIntent(null),
    takePendingFiles: () => { const f = pendingFiles; setPendingFiles([]); return f },
    queueFiles: (paths) => { setPendingFiles((f) => [...f, ...paths]); setPage('print') }
  }
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}

export function useApp(): Ctx {
  const c = useContext(AppCtx)
  if (!c) throw new Error('useApp outside provider')
  return c
}

/** Small helper so pages can run an async action with a busy flag and error toast. */
export function useAction(): [boolean, <T>(fn: () => Promise<T>, ok?: string) => Promise<T | undefined>] {
  const { toast } = useApp()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    setBusy(true)
    try {
      const r = await fn()
      if (ok) toast(ok)
      return r
    } catch (e) {
      toast(cleanError(e), 'crit')
      return undefined
    } finally {
      setBusy(false)
    }
  }, [toast])
  return [busy, run]
}

export function cleanError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
