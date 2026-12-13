import { describe, expect, it } from 'vitest'
import { booksLabel, describeBooks, rankByMatch, scoreVerse, SECTIONS, tapBook } from './searchFilters'
import { buildQuery } from './vocabulary'

describe('book ranges', () => {
  it('taps one book, then another for a range either way; a third tap starts again', () => {
    const one = tapBook(null, false, 45)
    expect(one).toEqual({ range: { from: 45, to: 45 }, pending: true })
    expect(tapBook(one.range, one.pending, 48)).toEqual({ range: { from: 45, to: 48 }, pending: false })
    expect(tapBook(one.range, one.pending, 40)).toEqual({ range: { from: 40, to: 45 }, pending: false })
    expect(tapBook({ from: 45, to: 48 }, false, 50)).toEqual({ range: { from: 50, to: 50 }, pending: true })
    expect(tapBook({ from: 1, to: 5 }, false, 2)).toEqual({ range: { from: 2, to: 2 }, pending: true })
  })

  it('labels the chip and the sheet', () => {
    expect(booksLabel(1, 999)).toBe('Books')
    expect(booksLabel(1, 39)).toBe('Old Testament')
    expect(booksLabel(23, 39)).toBe('Prophets')
    expect(booksLabel(45, 45)).toBe('Romans')
    expect(booksLabel(52, 52)).toBe('1 Thess')
    expect(booksLabel(1, 2)).toBe('Gen–Exod')
    expect(describeBooks(null)).toBe('Tap a book, or two to search the books between')
    expect(describeBooks({ from: 1, to: 5 })).toBe('Genesis – Deuteronomy')
  })

  it('has sections covering the 66 books once', () => {
    expect(SECTIONS.flatMap((s) => Array.from({ length: s.to - s.from + 1 }, (_, i) => s.from + i))).toEqual(
      Array.from({ length: 66 }, (_, i) => i + 1),
    )
  })
})

describe('best match', () => {
  const typed = ['lamp', 'shines']
  it('puts a phrase first, then nearby words, then scattered ones', () => {
    const verses = [
      'The shines of the old harbour were far from any lamp that night by the water.',
      'Her lamp shines over the quiet field.',
      'A lamp there still shines on.',
    ]
    expect(rankByMatch(verses, (v) => v, typed)).toEqual([verses[1], verses[2], verses[0]])
  })

  it('prefers whole words, counts repeats, and folds accents', () => {
    expect(scoreVerse('A lamp.', ['lamp'])).toBe(3)
    expect(scoreVerse('The lamplighter.', ['lamp'])).toBe(1)
    expect(scoreVerse('The lantern.', ['lamp'], ['lantern'])).toBe(1)
    expect(scoreVerse('Lamp, lamp, lamp, lamp, lamp.', ['lamp'])).toBe(6)
    expect(scoreVerse('The café opened.', ['cafe'])).toBe(3)
  })

  it('breaks ties by shorter verse, then order', () => {
    const verses = ['The lamp stood on the long low table.', 'The lamp stood.', 'One lamp stood.']
    expect(rankByMatch(verses, (v) => v, ['lamp'])).toEqual([verses[1], verses[2], verses[0]])
  })
})

describe('exact queries', () => {
  it('make the whole input one phrase of whole words', () => {
    const q = buildQuery('Love "one" another\'s', () => [{ match: 'x', shown: 'x' }], true)!
    expect(q.match).toBe('"love one another"')
    expect(q.highlight).toEqual(['love', 'one', 'another'])
    expect(q.shown).toEqual([])
    expect(buildQuery('  ', undefined, true)).toBeNull()
  })

  it('keep the typed words apart from other spellings', () => {
    const q = buildQuery('fiath hope', (w) => (w === 'fiath' ? [{ match: 'faith', shown: 'faith' }] : []))!
    expect(q.typed).toEqual(['fiath', 'hope'])
  })
})
