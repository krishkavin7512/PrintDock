import type { PrintOptions } from './types'

/**
 * The order faces are sent in, so the job comes out of the G4780 in reading order:
 * page 1 face up on top of the output tray, its top edge pointing out.
 *
 * The printer prints the first face of a sheet, turns the sheet over, prints the
 * second face and drops it with that second face up. Sending the last sheet first,
 * and each sheet's odd page as its second face, leaves page 1 on top, face up.
 * (Which physical side of a sheet is "the front" doesn't matter, only how the two
 * pages on it sit relative to each other.)
 */
export function collateFaces(faces: (number | null)[], sides: PrintOptions['sides']): (number | null)[] {
  if (sides === 'one-sided') return [...faces].reverse()
  const sheets: (number | null)[][] = []
  for (let i = 0; i < faces.length; i += 2) sheets.push([faces[i + 1] ?? null, faces[i]])
  return sheets.reverse().flat()
}
