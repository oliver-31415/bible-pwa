import { describe, expect, it } from 'vitest'
import {
  BOOKS,
  SINGLE_CHAPTER_BOOKS,
  bookName,
  chapterCount,
  chapterName,
  filterBooks,
  findBook,
  getBook,
} from './books'

describe('books', () => {
  it('has 66 canonical Protestant books with 1189 total chapters', () => {
    expect(BOOKS).toHaveLength(66)
    expect(BOOKS.map((b) => b.number)).toEqual(Array.from({ length: 66 }, (_, i) => i + 1))
    const totalChapters = BOOKS.reduce((sum, b) => sum + b.chapters, 0)
    expect(totalChapters).toBe(1189)
    expect(BOOKS.filter((b) => !b.isNewTestament)).toHaveLength(39)
    expect(BOOKS.filter((b) => b.isNewTestament)).toHaveLength(27)
  })

  it('marks single-chapter books consistently', () => {
    const ones = new Set(BOOKS.filter((b) => b.chapters === 1).map((b) => b.number))
    expect(ones).toEqual(SINGLE_CHAPTER_BOOKS)
    expect([...SINGLE_CHAPTER_BOOKS]).toEqual([31, 57, 63, 64, 65])
  })

  it('resolves names, chapter names, and fallback books', () => {
    expect(bookName(1)).toBe('Genesis')
    expect(bookName(19)).toBe('Psalms')
    expect(chapterName(19)).toBe('Psalm')
    expect(chapterName(43)).toBe('John')
    expect(chapterCount(19)).toBe(150)
    expect(getBook(99)).toEqual({
      number: 99,
      name: 'Book 99',
      short: 'B99',
      aliases: [],
      chapters: 0,
      isNewTestament: true,
    })
  })

  it('finds books by name, abbreviation, alias, ordinal, and prefix', () => {
    expect(findBook('jn')?.number).toBe(43)
    expect(findBook('1 cor')?.number).toBe(46)
    expect(findBook('First Corinthians')?.number).toBe(46)
    expect(findBook('II Peter')?.number).toBe(61)
    expect(findBook('3rd John')?.number).toBe(64)
    expect(findBook('Song of Solomon')?.number).toBe(22)
    expect(findBook('rev')?.number).toBe(66)
    expect(findBook('  ')).toBeNull()
    expect(findBook('xyz')).toBeNull()
  })

  it('filters books for the navigator', () => {
    expect(filterBooks('')).toHaveLength(66)
    expect(filterBooks('1 ').map((b) => b.number)).toEqual([9, 11, 13, 46, 52, 54, 60, 62])
    expect(filterBooks('ph').map((b) => b.number)).toEqual([50, 57])
  })
})
