// Bible search's filters: which books, one translation or all, and the order. The same rules as Android's
// SearchFilters.kt, so the two apps search alike.

import { fold } from './vocabulary'
import { getBook } from './books'

export type SearchSort = 'bible' | 'best'

export interface SearchFilters {
  from: number
  to: number
  /** Only verses that match in this translation, shown in its wording; null for all. */
  only: number | null
  sort: SearchSort
}

export const ALL_BOOKS = { from: 1, to: 999 }
export const defaultFilters = (): SearchFilters => ({ ...ALL_BOOKS, only: null, sort: 'bible' })
export const allBooks = (f: { from: number; to: number }) => f.from <= 1 && f.to >= 999

/** A run of books with a name: a testament or a section of the book grid. */
export interface BookSection {
  name: string
  from: number
  to: number
}

export const OLD_TESTAMENT: BookSection = { name: 'Old Testament', from: 1, to: 39 }
export const NEW_TESTAMENT: BookSection = { name: 'New Testament', from: 40, to: 66 }

/** The book grid's sections, in reading order. */
export const SECTIONS: readonly BookSection[] = [
  { name: 'Law', from: 1, to: 5 },
  { name: 'History', from: 6, to: 17 },
  { name: 'Wisdom', from: 18, to: 22 },
  { name: 'Prophets', from: 23, to: 39 },
  { name: 'Gospels & Acts', from: 40, to: 44 },
  { name: 'Letters & Revelation', from: 45, to: 66 },
]

const isApocrypha = (n: number) => n > 66

/**
 * The books chosen after tapping `book` in the grid. Tapping the one book chosen lets it go (nothing: all books).
 * With one book chosen and `pending` (waiting for the other end), the tap makes a range from it to `book`;
 * otherwise, or across the Apocrypha's edge, it starts again with just `book`. Returns the range (null for none)
 * and whether it still waits for another end.
 */
export function tapBook(
  chosen: { from: number; to: number } | null,
  pending: boolean,
  book: number,
): { range: { from: number; to: number } | null; pending: boolean } {
  if (chosen && chosen.from === book && chosen.to === book) return { range: null, pending: false }
  if (!chosen || !pending || chosen.from !== chosen.to || isApocrypha(chosen.from) !== isApocrypha(book)) {
    return { range: { from: book, to: book }, pending: true }
  }
  return { range: { from: Math.min(chosen.from, book), to: Math.max(chosen.from, book) }, pending: false }
}

/** What the Books chip says: its own name for all books, else the testament, section, book or a short range. */
export function booksLabel(from: number, to: number): string {
  if (from <= 1 && to >= 999) return 'Books'
  const named = [OLD_TESTAMENT, NEW_TESTAMENT, ...SECTIONS].find((s) => s.from === from && s.to === to)
  if (named) return named.name
  if (from === to) {
    const b = getBook(from)
    return b.name.length > 12 ? b.short : b.name
  }
  return `${getBook(from).short}–${getBook(to).short}`
}

/** The line under the Books sheet's title: "Genesis – Deuteronomy", "Romans", or how to choose. */
export function describeBooks(chosen: { from: number; to: number } | null): string {
  if (!chosen) return 'All books · tap one, or two for those between'
  if (chosen.from === chosen.to) return getBook(chosen.from).name
  return `${getBook(chosen.from).name} – ${getBook(chosen.to).name}`
}

const TOKEN = /[\p{L}\p{N}]+/gu

export const words = (text: string) => [...text.matchAll(TOKEN)].map((m) => fold(m[0]))

/**
 * A verse's score for the `typed` words (folded), with `alternatives` (other spellings searched): +3 for each typed
 * word the verse has whole, else +1 if a word starts with it or is an alternative; +1 for each further whole
 * occurrence, at most +3; and with two or more words, +6 if they stand together in order, else +2 if all fall within
 * the number of words plus three.
 */
export function scoreVerse(text: string, typed: string[], alternatives: readonly string[] = []): number {
  if (typed.length === 0) return 0
  const verse = words(text)
  const alts = new Set(alternatives)
  let score = 0
  let extra = 0
  for (const w of new Set(typed)) {
    const whole = verse.filter((x) => x === w).length
    if (whole > 0) score += 3
    else if (verse.some((x) => x.startsWith(w) || alts.has(x))) score += 1
    extra += Math.max(0, whole - 1)
  }
  score += Math.min(3, extra)
  if (typed.length >= 2) {
    const together = verse.some((_, i) => typed.every((w, j) => verse[i + j] === w))
    if (together) score += 6
    else if (within(verse, [...new Set(typed)], typed.length + 3)) score += 2
  }
  return score
}

function within(verse: string[], wanted: string[], size: number) {
  if (wanted.some((w) => !verse.includes(w))) return false
  return verse.some((_, i) => {
    const run = verse.slice(i, i + size)
    return wanted.every((w) => run.includes(w))
  })
}

/** `items` best first: higher score, then fewer words, then their order as given (Bible order). */
export function rankByMatch<T>(items: T[], text: (t: T) => string, typed: string[], alternatives: readonly string[] = []): T[] {
  return items
    .map((item, i) => ({ item, i, score: scoreVerse(text(item), typed, alternatives), size: words(text(item)).length }))
    .sort((a, b) => b.score - a.score || a.size - b.size || a.i - b.i)
    .map((x) => x.item)
}
