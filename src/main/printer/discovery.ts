import { Bonjour } from 'bonjour-service'

export interface FoundPrinter {
  host: string
  name: string
  model: string
  uuid: string
}

/**
 * Looks for IPP printers on the local network with mDNS. Used when the saved
 * address stops answering (for example after a router change).
 */
export function discoverPrinters(timeoutMs = 4000): Promise<FoundPrinter[]> {
  return new Promise((resolve) => {
    const found = new Map<string, FoundPrinter>()
    let bonjour: Bonjour | null = null
    try {
      bonjour = new Bonjour()
    } catch {
      resolve([])
      return
    }
    const browser = bonjour.find({ type: 'ipp' }, (svc) => {
      const v4 = (svc.addresses ?? []).find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a))
      if (!v4) return
      const txt = (svc.txt ?? {}) as Record<string, string>
      found.set(v4, {
        host: v4,
        name: svc.name,
        model: txt.ty ?? txt.product ?? svc.name,
        uuid: (txt.UUID ?? txt.uuid ?? '').toLowerCase()
      })
    })
    setTimeout(() => {
      browser.stop()
      bonjour?.destroy()
      resolve([...found.values()])
    }, timeoutMs)
  })
}
