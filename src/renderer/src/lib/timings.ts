import { useEffect, useReducer } from 'react'
import type { TimingSample } from '@shared/estimate'

/** The user's real job durations (from %APPDATA%), shared by every screen that shows an estimate. */
let cache: TimingSample[] = []
let loaded = false
const subscribers = new Set<() => void>()

export function refreshTimings(): void {
  loaded = true
  void window.printdock.timings().then((t) => { cache = t; subscribers.forEach((f) => f()) })
}

export function useTimings(): TimingSample[] {
  const [, rerender] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    subscribers.add(rerender)
    if (!loaded) {
      refreshTimings()
      // A finished print is recorded in the background, then announced as a history change.
      window.printdock.on('history', refreshTimings)
    }
    return () => { subscribers.delete(rerender) }
  }, [])
  return cache
}

export async function recordTiming(sample: TimingSample): Promise<void> {
  await window.printdock.addTiming(sample).catch(() => undefined)
  refreshTimings()
}
