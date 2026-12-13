// Bible search's filters: which books, one translation or all, only the owner's own verses, and the order. The same rules as Android's
// SearchFilters.kt, so the two apps search alike.

import { fold } from './vocabulary'
import { getBook } from './books'

export type SearchSort = 'bible' | 'best' | 'written'

export const SORT_NAMES: Record<SearchSort, string> = { bible: 'Bible order', best: 'Best match', written: 'Chronological' }

/** Which verses: any, only highlighted ones, or only ones in the owner's notes and topics. */
export type SearchMarks = 'any' | 'highlighted' | 'mine'

export const MARKS_NAMES: Record<SearchMarks, string> = { any: 'All verses', highlighted: 'Highlighted', mine: 'In my notes & topics' }

export interface SearchFilters {
  from: number
  to: number
  /** Only verses that match in this translation, shown in its wording; null for all. */
  only: number | null
  sort: SearchSort
  marks: SearchMarks
}

export const ALL_BOOKS = { from: 1, to: 999 }
export const defaultFilters = (): SearchFilters => ({ ...ALL_BOOKS, only: null, sort: 'bible', marks: 'any' })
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

/** The dates Chronological order goes by: one of three datings of when each book was written, or when its events happened. */
export type Dating = 'classical' | 'rabbinic' | 'critical' | 'events'

/** The datings as Settings lists them. */
export const DATINGS: readonly { id: Dating; title: string; about: string }[] = [
  { id: 'classical', title: 'Classical', about: 'When written, by traditional dates: Job and Moses first, John last' },
  { id: 'rabbinic', title: 'Rabbinic', about: 'When written, by the Talmud’s authors: Moses to Ezra' },
  { id: 'critical', title: 'Critical', about: 'When written, by modern scholarship: Amos first, 2 Peter last' },
  { id: 'events', title: 'Events', about: 'When it happened: Creation first, the early church last' },
]

/** The Apocrypha (Android), by their usual scholarly dates under each dating of when books were written. */
const APOCRYPHA_WRITTEN: Readonly<Record<number, number>> = {
  73: -300, 67: -200, 81: -200, 71: -180, 68: -150, 72: -150, 74: -150, 79: -150, 78: -110, 69: -100, 75: -100,
  76: -100, 77: -100, 80: -100, 70: -50, 82: -50, 84: 50, 83: 100,
}

/**
 * A year for each book (negative for BC), approximate and only for ordering.
 *
 * Classical: the dating most traditional study Bibles give. Moses wrote the Law, David most Psalms, Solomon his
 * books, and the prophets wrote in their own day. Paul's letters come in the order he wrote them, and John's
 * writings last.
 *
 * Critical: the dating common in modern scholarship, by when a book took roughly its present form. The
 * eighth-century prophets come first. The Deuteronomistic history comes after the exile, then the Pentateuch's
 * final form, with Daniel in 165 BC. Paul's undisputed letters precede the Gospels, and 2 Peter is last.
 *
 * Rabbinic: the authors the Talmud names (Bava Batra 14b–15a), at their traditional dates. Moses wrote the Law and
 * Job, and Joshua his book. Samuel wrote Judges, Ruth and Samuel, and David the Psalms. Hezekiah's circle wrote
 * Isaiah, Proverbs, the Song and Ecclesiastes. Jeremiah wrote his book, Kings and Lamentations, and Ezra his book
 * and Chronicles. The Men of the Great Assembly wrote Ezekiel, the Twelve, Daniel and Esther. It covers the Hebrew
 * Bible only, so the New Testament keeps the classical dates.
 *
 * Events: when each book's story begins, not when it was written. Genesis starts at Creation and Job is set in the
 * patriarchs' day. Kings and Chronicles start with Solomon and David, and each prophet comes in their own day.
 * Luke and Matthew start at the births, Mark and John at the ministry, and the letters come when they were sent. In
 * the Apocrypha, a book's setting counts the same way, as with Tobit in the Assyrian exile.
 */
export const WRITTEN: Readonly<Record<Dating, Readonly<Record<number, number>>>> = {
  classical: {
    18: -1500, 1: -1445, 2: -1445, 3: -1444, 4: -1407, 5: -1406, 6: -1390, 7: -1050, 8: -1000, 19: -1000,
    22: -965, 20: -950, 21: -935, 9: -930, 10: -930, 31: -845, 29: -835, 32: -760, 30: -760, 28: -755, 33: -735,
    23: -700, 34: -650, 36: -630, 35: -607, 24: -586, 25: -586, 26: -571, 11: -560, 12: -560, 27: -535, 37: -520,
    38: -518, 17: -470, 15: -440, 13: -430, 14: -430, 16: -430, 39: -430,
    59: 46, 48: 49, 52: 51, 53: 51, 46: 55, 47: 56, 45: 57, 41: 58, 40: 60, 42: 60, 49: 61, 51: 61, 57: 61, 50: 62,
    44: 62, 54: 63, 56: 63, 60: 64, 61: 66, 55: 67, 58: 67, 65: 68, 43: 85, 62: 90, 63: 90, 64: 90, 66: 95,
    ...APOCRYPHA_WRITTEN,
  },
  rabbinic: {
    1: -1410, 2: -1410, 3: -1410, 4: -1410, 5: -1410, 18: -1406, 6: -1380, 7: -1020, 8: -1020, 9: -1020, 10: -1020,
    19: -970, 23: -700, 20: -700, 22: -700, 21: -700, 24: -580, 11: -580, 12: -580, 25: -580, 15: -445, 16: -445,
    13: -445, 14: -445, 26: -400, 28: -400, 29: -400, 30: -400, 31: -400, 32: -400, 33: -400, 34: -400, 35: -400,
    36: -400, 37: -400, 38: -400, 39: -400, 27: -400, 17: -400,
    59: 46, 48: 49, 52: 51, 53: 51, 46: 55, 47: 56, 45: 57, 41: 58, 40: 60, 42: 60, 49: 61, 51: 61, 57: 61, 50: 62,
    44: 62, 54: 63, 56: 63, 60: 64, 61: 66, 55: 67, 58: 67, 65: 68, 43: 85, 62: 90, 63: 90, 64: 90, 66: 95,
    ...APOCRYPHA_WRITTEN,
  },
  critical: {
    30: -760, 28: -740, 33: -700, 36: -625, 5: -620, 34: -612, 35: -600, 25: -580, 24: -570, 26: -570, 6: -560,
    7: -560, 9: -560, 10: -560, 11: -560, 12: -560, 31: -550, 37: -520, 23: -500, 38: -500, 3: -480, 39: -460,
    1: -450, 2: -450, 4: -450, 8: -450, 18: -450, 20: -400, 29: -400, 32: -400, 15: -350, 16: -350, 13: -350,
    14: -350, 19: -300, 22: -300, 17: -300, 21: -250, 27: -165,
    52: 50, 48: 54, 46: 54, 47: 55, 50: 55, 57: 55, 45: 57, 41: 70, 51: 75, 53: 80, 40: 85, 42: 85, 58: 85, 44: 90,
    49: 90, 59: 90, 60: 90, 43: 95, 66: 95, 62: 100, 63: 100, 64: 100, 65: 100, 54: 110, 55: 110, 56: 110, 61: 120,
    ...APOCRYPHA_WRITTEN,
  },
  events: {
    1: -4000, 18: -2000, 2: -1526, 3: -1445, 4: -1444, 5: -1406, 6: -1406, 7: -1380, 8: -1150, 9: -1105, 19: -1000,
    10: -1010, 13: -1010, 11: -970, 14: -970, 22: -965, 20: -950, 21: -935, 12: -853, 29: -835, 32: -780, 30: -760,
    28: -755, 23: -740, 33: -735, 34: -650, 36: -630, 24: -627, 35: -607, 27: -605, 26: -593, 25: -586, 31: -586,
    15: -538, 37: -520, 38: -520, 17: -483, 16: -445, 39: -430,
    42: -6, 40: -5, 41: 27, 43: 27, 44: 30,
    59: 46, 48: 49, 52: 51, 53: 51, 46: 55, 47: 56, 45: 57, 49: 61, 51: 61, 57: 61, 50: 62, 54: 63, 56: 63, 60: 64,
    61: 66, 55: 67, 58: 67, 65: 68, 62: 90, 63: 90, 64: 90, 66: 95,
    81: -1025, 70: -950, 67: -720, 80: -680, 68: -650, 79: -622, 74: -600, 73: -597, 75: -590, 83: -557, 72: -582,
    76: -539, 69: -483, 82: -217, 71: -180, 78: -180, 77: -175, 84: -170,
  },
}

/** Verses in the order their books were written; within a book, in order. */
export function byDateWritten<T>(items: T[], at: (t: T) => { book: number; chapter: number; verse: number }, dating: Dating = 'classical'): T[] {
  const years = WRITTEN[dating]
  const year = (b: number) => years[b] ?? 0
  return [...items].sort((x, y) => {
    const a = at(x)
    const b = at(y)
    return year(a.book) - year(b.book) || a.book - b.book || a.chapter - b.chapter || a.verse - b.verse
  })
}

/** A verse's key in the sets `keepMarked` takes. */
export const verseKey = (book: number, chapter: number, verse: number) => `${book}:${chapter}:${verse}`

/** Only the verses the owner has highlighted (`highlighted`, by `verseKey`) or put in a note or topic (`passages`). */
export function keepMarked<T>(
  items: T[],
  at: (t: T) => { book: number; chapter: number; verse: number },
  marks: SearchMarks,
  highlighted: ReadonlySet<string>,
  passages: readonly { book: number; chapter: number; verseStart: number; verseEnd: number }[],
): T[] {
  if (marks === 'any') return items
  if (marks === 'highlighted') return items.filter((t) => { const v = at(t); return highlighted.has(verseKey(v.book, v.chapter, v.verse)) })
  return items.filter((t) => {
    const v = at(t)
    return passages.some((p) => p.book === v.book && p.chapter === v.chapter && v.verse >= p.verseStart && v.verse <= p.verseEnd)
  })
}
