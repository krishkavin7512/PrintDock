import { app } from 'electron'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'

/**
 * Unsaved scans, kept on disk so they survive quitting PrintDock or a restart
 * until they are saved or cleared. One JPEG per page plus a small manifest,
 * in %APPDATA%\PrintDock\scan-draft (per Windows user).
 */

export interface DraftPage { id: string; width: number; height: number; dpi: number; blank?: boolean }
export interface DraftManifest {
  pages: DraftPage[]
  /** Fronts waiting for their backs in a double-sided feeder scan. */
  fronts: DraftPage[]
  phase: 'idle' | 'flip'
  profileId?: string
  fileName?: string
  at: number
}

const dir = (): string => join(app.getPath('userData'), 'scan-draft')
const SAFE_ID = /^[a-zA-Z0-9-]{8,64}$/

export async function putDraftImage(id: string, jpeg: Uint8Array): Promise<void> {
  if (!SAFE_ID.test(id)) throw new Error('Bad page id')
  await fs.mkdir(dir(), { recursive: true })
  const file = join(dir(), `${id}.jpg`)
  await fs.access(file).catch(() => fs.writeFile(file, jpeg))
}

export async function writeDraftManifest(m: DraftManifest): Promise<void> {
  await fs.mkdir(dir(), { recursive: true })
  const keep = new Set([...m.pages, ...m.fronts].map((p) => `${p.id}.jpg`))
  await fs.writeFile(join(dir(), 'manifest.json'), JSON.stringify(m), 'utf8')
  for (const f of await fs.readdir(dir())) {
    if (f.endsWith('.jpg') && !keep.has(f)) await fs.rm(join(dir(), f), { force: true })
  }
}

export async function loadDraft(): Promise<{ manifest: DraftManifest; images: Record<string, Uint8Array> } | null> {
  try {
    const manifest = JSON.parse(await fs.readFile(join(dir(), 'manifest.json'), 'utf8')) as DraftManifest
    const images: Record<string, Uint8Array> = {}
    for (const p of [...manifest.pages, ...manifest.fronts]) {
      if (!SAFE_ID.test(p.id) || images[p.id]) continue
      images[p.id] = new Uint8Array(await fs.readFile(join(dir(), `${p.id}.jpg`)))
    }
    if (!manifest.pages.length && !manifest.fronts.length) return null
    return { manifest, images }
  } catch {
    return null
  }
}

export async function clearDraft(): Promise<void> {
  await fs.rm(dir(), { recursive: true, force: true })
}
