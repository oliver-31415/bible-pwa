import { describe, expect, it } from 'vitest'
import { bookPart, hasChapter, parseReference } from './reference'

describe('ReferenceParser', () => {
  it('parses typed references', () => {
    expect(parseReference('jn 3:16')).toEqual({ book: 43, chapter: 3, verse: 16 })
    expect(parseReference('John 3 16')).toEqual({ book: 43, chapter: 3, verse: 16 })
    expect(parseReference('jn3:16')).toEqual({ book: 43, chapter: 3, verse: 16 })
    expect(parseReference('1 cor 13')).toEqual({ book: 46, chapter: 13 })
    expect(parseReference('1cor 13')).toEqual({ book: 46, chapter: 13 })
    expect(parseReference('ps 23')).toEqual({ book: 19, chapter: 23 })
    expect(parseReference('Rom 8:28-30')).toEqual({ book: 45, chapter: 8, verse: 28, verseEnd: 30 })
    expect(parseReference('song of solomon 2:1')).toEqual({ book: 22, chapter: 2, verse: 1 })
    expect(parseReference('1 john 1')).toEqual({ book: 62, chapter: 1 })
    expect(parseReference('gen')).toEqual({ book: 1, chapter: 1 })
    expect(parseReference('xyz 3')).toBeNull()
  })

  it('treats a lone number as a verse in single-chapter books', () => {
    const isJude = (b: number) => b === 65
    expect(parseReference('jude 24', isJude)).toEqual({ book: 65, chapter: 1, verse: 24 })
    expect(parseReference('jude 1:24', isJude)).toEqual({ book: 65, chapter: 1, verse: 24 })
  })

  it('handles ranges', () => {
    expect(parseReference('jude 24-25', (b) => b === 65)).toEqual({
      book: 65,
      chapter: 1,
      verse: 24,
      verseEnd: 25,
    })
    expect(parseReference('rom 8-9')).toEqual({ book: 45, chapter: 8 })
    expect(parseReference('rom 8:28-30')).toEqual({ book: 45, chapter: 8, verse: 28, verseEnd: 30 })
    expect(parseReference('rom 8:28–30')).toEqual({ book: 45, chapter: 8, verse: 28, verseEnd: 30 })
  })

  it('rejects chapter or verse zero', () => {
    expect(parseReference('gen 0')).toBeNull()
    expect(parseReference('gen 1:0')).toBeNull()
  })

  it('knows when a chapter was typed and extracts the book part', () => {
    expect(hasChapter('1 john')).toBe(false)
    expect(hasChapter('1 john 2')).toBe(true)
    expect(hasChapter('jn3')).toBe(true)
    expect(bookPart('1 cor 13:4')).toBe('1 cor')
    expect(bookPart('  gen  ')).toBe('gen')
  })
})
