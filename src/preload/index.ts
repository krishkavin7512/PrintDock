import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'

const invoke = (channel: string, ...args: unknown[]): Promise<unknown> => ipcRenderer.invoke(channel, ...args)

const api = {
  platform: process.platform,
  version: ipcRenderer.sendSync('app:version') as string,
  user: ipcRenderer.sendSync('app:user') as string,

  status: () => invoke('printer:status'),
  capabilities: () => invoke('printer:capabilities'),
  refresh: () => invoke('printer:refresh'),
  webInfo: () => invoke('printer:web-info'),
  jobs: (which: string) => invoke('printer:jobs', which),
  cancelJob: (id: number) => invoke('printer:cancel-job', id),
  identify: () => invoke('printer:identify'),
  discover: () => invoke('printer:discover'),

  startScan: (args: unknown) => invoke('scan:start', args),
  cancelScan: () => invoke('scan:cancel'),
  saveScan: (req: unknown) => invoke('scan:save', req),
  ocrText: (jpeg: Uint8Array, dpi: number) => invoke('scan:ocr-text', jpeg, dpi),
  orientation: (jpeg: Uint8Array) => invoke('scan:orientation', jpeg),

  pathForFile: (file: File) => webUtils.getPathForFile(file),
  pickFiles: () => invoke('files:pick'),
  openFiles: (paths: string[]) => invoke('files:open', paths),
  convertOffice: (path: string) => invoke('files:convert-office', path),
  printBegin: (args: unknown) => invoke('print:begin', args),
  printChunk: (token: string, chunk: Uint8Array) => invoke('print:chunk', token, chunk),
  printFinish: (token: string) => invoke('print:finish', token),
  printAbort: (token: string) => invoke('print:abort', token),

  settings: () => invoke('settings:get'),
  saveSettings: (patch: unknown) => invoke('settings:set', patch),
  history: () => invoke('history:list'),
  clearHistory: () => invoke('history:clear'),
  inkSamples: () => invoke('history:ink'),
  testNotification: () => invoke('notify:test'),
  pickFolder: (current?: string) => invoke('files:pick-folder', current),

  openPath: (p: string) => invoke('shell:open-path', p),
  showInFolder: (p: string) => invoke('shell:show-in-folder', p),
  copyFile: (p: string) => invoke('shell:copy-file', p),
  openExternal: (url: string) => invoke('shell:open-external', url),
  openPrinterWebPage: (page?: string) => invoke('printer:open-web', page),
  openDriverMaintenance: () => invoke('printer:open-driver'),

  printerLoginState: () => invoke('rui:state'),
  printerLogin: (password: string, remember: boolean) => invoke('rui:login', password, remember),
  printerLogout: () => invoke('rui:logout'),
  deviceSettings: () => invoke('rui:settings'),
  setDeviceSettings: (patch: unknown) => invoke('rui:set', patch),
  runPrinterJob: (cgi: string) => invoke('rui:job', cgi),
  cancelPrinterJob: () => invoke('rui:cancel'),

  draftPut: (id: string, jpeg: Uint8Array) => invoke('draft:put', id, jpeg),
  draftManifest: (m: unknown) => invoke('draft:manifest', m),
  draftLoad: () => invoke('draft:load'),
  draftClear: () => invoke('draft:clear'),
  timings: () => invoke('timings:list'),
  addTiming: (sample: unknown) => invoke('timings:add', sample),
  windowControls: (action: string) => invoke('window:control', action),

  checkUpdates: () => invoke('update:check'),
  installUpdate: () => invoke('update:install'),

  on: (event: string, cb: (payload: unknown) => void) => {
    const listener = (_e: IpcRendererEvent, payload: unknown): void => cb(payload)
    ipcRenderer.on(`event:${event}`, listener)
    return () => ipcRenderer.removeListener(`event:${event}`, listener)
  }
}

contextBridge.exposeInMainWorld('printdock', api)
