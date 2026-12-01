import { app, Menu, nativeImage, Tray } from 'electron'
import { join } from 'node:path'
import type { PrinterStatus } from '@shared/types'

let tray: Tray | null = null

export function trayIconPath(name = 'tray.png'): string {
  return app.isPackaged ? join(process.resourcesPath, 'tray', name) : join(app.getAppPath(), 'build', 'tray', name)
}

export interface TrayActions {
  open: (page?: string) => void
  scan: () => void
  print: () => void
  identify: () => void
  quit: () => void
}

export function createTray(actions: TrayActions): Tray {
  tray = new Tray(nativeImage.createFromPath(trayIconPath()))
  tray.setToolTip('PrintDock')
  tray.on('click', () => actions.open())
  updateTray(null, actions)
  return tray
}

function inkLine(s: PrinterStatus | null): string {
  if (!s || !s.reachable) return 'Printer offline'
  const inks = s.markers.filter((m) => m.type !== 'waste-ink').map((m) => `${m.name.slice(0, 1)} ${m.level}%`)
  return inks.join(' · ') || 'Ink levels unknown'
}

export function updateTray(s: PrinterStatus | null, actions: TrayActions): void {
  if (!tray) return
  const problem = s?.reasons.find((r) => r.severity === 'error')
  const state = !s ? 'Connecting…' : !s.reachable ? 'Offline' : problem ? problem.message : s.state === 'printing' ? 'Printing…' : 'Ready'
  tray.setToolTip(`PrintDock: ${state}\n${inkLine(s)}`)
  const icon = !s || !s.reachable ? 'tray-offline.png' : problem ? 'tray-alert.png' : 'tray.png'
  tray.setImage(nativeImage.createFromPath(trayIconPath(icon)))
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Canon G4780: ${state}`, enabled: false },
    { label: inkLine(s), enabled: false },
    { type: 'separator' },
    { label: 'Open PrintDock', click: () => actions.open() },
    { label: 'Scan a document', click: () => actions.scan(), enabled: !!s?.reachable },
    { label: 'Print a file…', click: () => actions.print(), enabled: !!s?.reachable },
    { label: 'Find my printer (beep)', click: () => actions.identify(), enabled: !!s?.reachable },
    { type: 'separator' },
    { label: 'Quit PrintDock', click: () => actions.quit() }
  ]))
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
}

export const appVersion = (): string => app.getVersion()
