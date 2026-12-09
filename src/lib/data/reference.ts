import type { Reference } from '../types'
import { findBook } from './books'

const PATTERN =
  /^\s*([1-3]?\s*[a-z][a-z .]*?)\s*(?:(\d+)(?:\s*[:.\s]\s*(\d+))?(?:\s*[-–]\s*(\d+))?)?\s*$/i

function toIntOrUndefined(s: string | undefined): number | undefined {
  if (s === undefined || s.length === 0) return undefined
  const n = Number.parseInt(s, 10)
  return Number.isSafeInteger(n) ? n : undefined
}

/**
 * Parses typed references such as "jn 3:16", "jn3:16", "1 cor 13", "ps 23 1", "Rom 8:28-30" or just "gen".
 * `singleChapter` says whether a book has one chapter, so "jude 24" means Jude 1:24.
 */
export function parseReference(
  input: string,
  singleChapter: (book: number) => boolean = () => false,
): Reference | null {
  const m = PATTERN.exec(input)
  if (!m) return null
  const book = findBook(m[1])
  if (!book) return null
  let chapter = toIntOrUndefined(m[2]) ?? 1
  let verse = toIntOrUndefined(m[3])
  const end = toIntOrUndefined(m[4])
  let verseEnd = end
  if (verse === undefined && end !== undefined) {
    // "jude 24-25" is a verse range; "rom 8-9" is a chapter range, so just go to its start.
    if (singleChapter(book.number)) {
      verse = chapter
      chapter = 1
    } else {
      verseEnd = undefined
    }
  } else if (singleChapter(book.number) && verse === undefined && chapter > 1) {
    verse = chapter
    chapter = 1
  }
  if (chapter < 1 || (verse !== undefined && verse < 1)) return null
  const ref: Reference = { book: book.number, chapter }
  if (verse !== undefined) ref.verse = verse
  if (verseEnd !== undefined) ref.verseEnd = verseEnd
  return ref
}

/** True once the user has typed a chapter number after the book name (not just "1 john"). */
export function hasChapter(input: string): boolean {
  const m = PATTERN.exec(input)
  return m !== null && m[2] !== undefined && m[2].length > 0
}

/** The book-name part of what's been typed, for filtering the book grid. */
export function bookPart(input: string): string {
  const m = PATTERN.exec(input)
  return (m ? m[1] : input).trim()
}
