import { app } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateState } from '@shared/types'

const { autoUpdater } = electronUpdater

/** Checks GitHub Releases for a newer PrintDock and installs it on the next restart. */
export function initUpdater(emit: (s: UpdateState) => void): { check: () => Promise<void>; install: () => void } {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('checking-for-update', () => emit({ state: 'checking' }))
  autoUpdater.on('update-available', (i) => emit({ state: 'available', version: i.version }))
  autoUpdater.on('update-not-available', () => emit({ state: 'none' }))
  autoUpdater.on('download-progress', (p) => emit({ state: 'downloading', progress: p.percent }))
  autoUpdater.on('update-downloaded', (i) => emit({ state: 'ready', version: i.version }))
  autoUpdater.on('error', (e) => emit({ state: 'error', message: e.message }))
  return {
    check: async () => {
      if (!app.isPackaged) { emit({ state: 'none', message: 'Updates are checked in the installed app only.' }); return }
      await autoUpdater.checkForUpdates().catch((e) => emit({ state: 'error', message: e.message }))
    },
    install: () => autoUpdater.quitAndInstall()
  }
}
