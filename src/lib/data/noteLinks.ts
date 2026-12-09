import type { FoundReference } from '../types'
import { BOOKS, SINGLE_CHAPTER_BOOKS } from './books'

function key(s: string): string {
  return s.toLowerCase().replace(/ /g, '').replace(/\.$/, '')
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const NAMES: ReadonlyMap<string, number> = (() => {
  const map = new Map<string, number>()
  for (const b of BOOKS) {
    const labels = [
      b.name,
      b.short,
      ...b.aliases,
      ...(b.number === 19 ? ['Psalm', 'Ps', 'Pss'] : []),
    ]
    for (const label of labels) {
      map.set(key(label), b.number)
    }
  }
  return map
})()

const PATTERN: RegExp = (() => {
  const alternatives = [...NAMES.keys()]
    .sort((a, b) => b.length - a.length)
    .map((k) =>
      // "1john" also matches "1 John" and "1John".
      escapeRegex(k).replace(/^([1-3])/, '$1\\s?'),
    )
    .join('|')
  return new RegExp(
    `(?<![\\p{L}\\d])(${alternatives})\\.?\\s+(\\d{1,3})(?::(\\d{1,3})(?:\\s*[–—-]\\s*(\\d{1,3}))?)?(?![\\p{L}\\d:])`,
    'giu',
  )
})()

/** Packed verse position `chapter * 1000 + verse` for a found reference's start. */
export function refStart(ref: FoundReference): number {
  return ref.chapter * 1000 + ref.verseStart
}

/** Packed verse position `chapter * 1000 + verse` for a found reference's end. */
export function refEnd(ref: FoundReference): number {
  return ref.chapter * 1000 + ref.verseEnd
}

/** Finds references like "Rom 5:8", "1 John 4:9–10" or "Psalm 23" in the owner's notes. */
export function findNoteLinks(text: string): FoundReference[] {
  const found: FoundReference[] = []
  PATTERN.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = PATTERN.exec(text)) !== null) {
    const book = NAMES.get(key(m[1]))
    if (book === undefined) continue
    const first = Number.parseInt(m[2], 10)
    const verse = m[3] !== undefined ? Number.parseInt(m[3], 10) : null
    // Two-letter abbreviations ("ex", "re") are ordinary words too, so they need a chapter and verse.
    if (verse === null && m[1].length <= 2) continue
    const start = m.index
    const end = m.index + m[0].length
    if (verse !== null) {
      const endVerse = m[4] !== undefined ? Math.max(verse, Number.parseInt(m[4], 10)) : verse
      found.push({ start, end, book, chapter: first, verseStart: verse, verseEnd: endVerse })
    } else if (SINGLE_CHAPTER_BOOKS.has(book)) {
      found.push({ start, end, book, chapter: 1, verseStart: first, verseEnd: first })
    } else {
      found.push({ start, end, book, chapter: first, verseStart: 0, verseEnd: 999 })
    }
  }
  return found
}
