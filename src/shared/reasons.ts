import type { StateReason } from './types'

/** Plain-language messages for IPP printer-state-reasons keywords. */
const MESSAGES: Record<string, string> = {
  'media-empty': 'Out of paper. Load paper in the rear tray.',
  'media-needed': 'The printer needs paper.',
  'media-jam': 'Paper jam. Open the printer and remove the stuck paper.',
  'media-low': 'Paper is running low.',
  'cover-open': 'A cover is open. Close it to continue.',
  'door-open': 'A door is open. Close it to continue.',
  'input-tray-missing': 'The paper tray is missing.',
  'output-tray-missing': 'The output tray is closed. Open the paper output tray.',
  'output-area-full': 'The output tray is full.',
  'marker-supply-low': 'An ink tank is running low.',
  'marker-supply-empty': 'An ink tank is empty.',
  'marker-waste-almost-full': 'The maintenance cartridge (waste ink) is nearly full.',
  'marker-waste-full': 'The maintenance cartridge (waste ink) is full. Replace it (MC-G07).',
  'toner-low': 'Ink is low.',
  'toner-empty': 'Ink is empty.',
  'offline-report': 'The printer reports itself offline.',
  'paused': 'The printer is paused.',
  'shutdown': 'The printer is shutting down.',
  'connecting-to-device': 'Connecting to the printer.',
  'timed-out': 'The printer stopped responding.',
  'stopped-partly': 'The printer stopped part-way through a job.',
  'moving-to-paused': 'The printer is pausing.',
  'interpreter-resource-unavailable': 'The printer ran out of memory for this job.',
  'other': 'The printer reported a problem. Check its screen.',
  'spool-area-full': 'The printer is busy with too many jobs.',
  'printer-restarted': 'The printer restarted.',
  'printer-shutdown': 'The printer was switched off.',
  'identify-printer-requested': 'Finding the printer (it should beep or flash).'
}

export function parseReason(raw: string): StateReason | null {
  if (!raw || raw === 'none') return null
  const m = /^(.*?)-(error|warning|report)$/.exec(raw)
  const keyword = m ? m[1] : raw
  const severity = (m ? m[2] : keyword === 'other' ? 'warning' : 'error') as StateReason['severity']
  const message = MESSAGES[keyword] ?? keyword.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
  return { keyword, severity, message }
}

export function parseReasons(list: string[]): StateReason[] {
  const out = list.map(parseReason).filter((r): r is StateReason => r !== null)
  // Out of paper is reported twice by the printer (media-empty and media-needed); keep the clearer one.
  return out.some((r) => r.keyword === 'media-empty') ? out.filter((r) => r.keyword !== 'media-needed') : out
}
