// How references are written throughout the app, as on Android (ReaderViewModel's companion).

import { chapterName, getBook } from './data/books'
import type { Passage, Verse } from './types'

export function label(book: number, chapter: number) {
  return `${chapterName(book)} ${chapter}`
}

/** Short form ("1 Thess 5") when the full name would crowd the top bar. */
export function shortLabel(book: number, chapter: number) {
  const name = chapterName(book)
  return `${name.length > 11 ? getBook(book).short : name} ${chapter}`
}

export function reference(book: number, chapter: number, start: number, end: number) {
  return `${chapterName(book)} ${chapter}:${start}` + (end > start ? `–${end}` : '')
}

/** "John 3:16–18", or "John 3:1, 5, 7–9" for a broken selection. */
export function referenceOf(book: number, chapter: number, verses: Iterable<number>) {
  const runs: [number, number][] = []
  for (const v of [...verses].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1]
    if (last && v === last[1] + 1) last[1] = v
    else runs.push([v, v])
  }
  return `${chapterName(book)} ${chapter}:` + runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ')
}

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

/** A passage's reference, or "Note · 8 Dec" for a note that isn't on any verses. */
export function passageLabel(p: Passage) {
  return p.book === 0 ? `Note · ${day.format(p.updatedAt)}` : reference(p.book, p.chapter, p.verseStart, p.verseEnd)
}

/** "John 3:16 (NIV)\n<text>" for copy and share. */
export function shareText(book: number, chapter: number, verses: Verse[], abbreviation: string) {
  if (verses.length === 0) return ''
  const title = referenceOf(book, chapter, verses.map((v) => v.verse))
  const body = verses.length === 1 ? verses[0].text : verses.map((v) => `${v.verse} ${v.text}`).join(' ')
  return `${title} (${abbreviation})\n${body.replace(/\n/g, ' ')}`
}

/** "Romans 8:1–17", or "Romans 7:7–8:4" across chapters, from a note's packed chapter·1000+verse span. */
export function spanLabel(book: number, start: number, end: number) {
  const [c1, v1, c2, v2] = [Math.floor(start / 1000), start % 1000, Math.floor(end / 1000), end % 1000]
  const name = chapterName(book)
  // Whole chapters end at verse 999.
  if (v2 >= 999 && v1 <= 1) return c1 === c2 ? `${name} ${c1}` : `${name} ${c1}–${c2}`
  if (v2 >= 999) return `${name} ${c1}:${v1}–${c2}`
  if (c1 === c2) return reference(book, c1, v1, v2)
  return `${name} ${c1}:${v1}–${c2}:${v2}`
}
