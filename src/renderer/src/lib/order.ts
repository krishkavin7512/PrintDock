/**
 * Putting scanned pages in order using the page numbers printed on them.
 *
 * A stack can go into the feeder in more than one way. Straight from the
 * printer, a double-sided stack lies back side up with the last sheet on top,
 * which makes the two passes come out exactly reversed. PrintDock reads the
 * header and footer of each page, finds numbers like "Page 3", "3 of 10" or a
 * lone "3", and keeps whichever arrangement of the scan reads in order.
 */

/** The page number printed in a header or footer, if there is one. */
export function parsePageNumber(text: string): number | null {
  const t = text.replace(/[|]/g, ' ')
  const page = /\b(?:page|pg|p)\.?\s*(\d{1,4})\b/i.exec(t)
  if (page) return Number(page[1])
  const of = /\b(\d{1,4})\s*(?:of|\/)\s*(\d{1,4})\b/i.exec(t)
  if (of && Number(of[1]) <= Number(of[2])) return Number(of[1])
  for (const line of t.split(/\n/)) {
    const lone = /^[\s\-–—(]*(\d{1,3})[\s\-–—).]*$/.exec(line)
    if (lone) return Number(lone[1])
  }
  return null
}

/**
 * How well a sequence of page numbers reads in order: +1 for every step up,
 * -1 for every step down, ignoring pages without a number.
 */
export function orderScore(numbers: (number | null)[]): number {
  const seq = numbers.filter((n): n is number => n !== null)
  let score = 0
  for (let i = 1; i < seq.length; i++) score += seq[i] > seq[i - 1] ? 1 : seq[i] < seq[i - 1] ? -1 : 0
  return score
}

/**
 * Picks the arrangement whose page numbers read best. The first candidate is
 * the normal one and wins ties, so nothing moves unless the numbers say so.
 */
export function pickOrder<T>(candidates: T[][], numberOf: (item: T) => number | null): { best: T[]; index: number; numbered: number } {
  const scores = candidates.map((c) => orderScore(c.map(numberOf)))
  const numbered = candidates[0].map(numberOf).filter((n) => n !== null).length
  let index = 0
  if (numbered >= 2) scores.forEach((s, i) => { if (s > scores[index]) index = i })
  return { best: candidates[index], index, numbered }
}

/** All the ways two feeder passes of a double-sided stack can pair up. */
export function duplexCandidates<T>(first: T[], second: T[]): T[][] {
  const zip = (a: T[], b: T[]): T[] => {
    const out: T[] = []
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (i < a.length) out.push(a[i])
      if (i < b.length) out.push(b[i])
    }
    return out
  }
  const normal = zip(first, [...second].reverse()) // fronts first, backs came out reversed
  const sameWay = zip(first, second) // backs came out in the same order
  return [normal, [...normal].reverse(), sameWay, [...sameWay].reverse()]
}
