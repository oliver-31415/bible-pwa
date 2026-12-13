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

  it('lets the one chosen book go when it is tapped again', () => {
    expect(tapBook({ from: 45, to: 45 }, true, 45)).toEqual({ range: null, pending: false })
    expect(tapBook({ from: 45, to: 45 }, false, 45)).toEqual({ range: null, pending: false })
  })

  it('labels the chip and the sheet', () => {
    expect(booksLabel(1, 999)).toBe('Books')
    expect(booksLabel(1, 39)).toBe('Old Testament')
    expect(booksLabel(23, 39)).toBe('Prophets')
    expect(booksLabel(45, 45)).toBe('Romans')
    expect(booksLabel(52, 52)).toBe('1 Thess')
    expect(booksLabel(1, 2)).toBe('Gen–Exod')
    expect(describeBooks(null)).toBe('All books · tap one, or two for those between')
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

describe('typed words', () => {
  it('leave out other spellings', () => {
    const q = buildQuery('fiath hope', (w) => (w === 'fiath' ? [{ match: 'faith', shown: 'faith' }] : []))!
    expect(q.typed).toEqual(['fiath', 'hope'])
  })
})

describe('date written', () => {
  it('orders books by when they were written, then by place', async () => {
    const { byDateWritten, WRITTEN } = await import('./searchFilters')
    const hits = [
      { book: 45, chapter: 5, verse: 8 },
      { book: 1, chapter: 1, verse: 1 },
      { book: 48, chapter: 2, verse: 20 },
      { book: 45, chapter: 1, verse: 7 },
      { book: 43, chapter: 3, verse: 16 },
      { book: 18, chapter: 1, verse: 1 },
    ]
    expect(byDateWritten(hits, (h) => h).map((h) => `${h.book}:${h.chapter}`)).toEqual(['18:1', '1:1', '48:2', '45:1', '45:5', '43:3'])
    // Critical dating puts Genesis after the exile and Galatians before Romans, both long after Amos's day.
    expect(byDateWritten(hits, (h) => h, 'critical').map((h) => `${h.book}:${h.chapter}`)).toEqual(['1:1', '18:1', '48:2', '45:1', '45:5', '43:3'])
    // Rabbinic dating has Job with the Law (Moses wrote both); Events starts at Creation and puts Luke's births first.
    expect(byDateWritten(hits, (h) => h, 'rabbinic').map((h) => `${h.book}:${h.chapter}`)).toEqual(['1:1', '18:1', '48:2', '45:1', '45:5', '43:3'])
    expect(byDateWritten([{ book: 40, chapter: 1, verse: 1 }, { book: 42, chapter: 1, verse: 5 }, { book: 1, chapter: 1, verse: 1 }], (h) => h, 'events').map((h) => h.book)).toEqual([1, 42, 40])
    for (const d of ['classical', 'rabbinic', 'critical', 'events'] as const) expect(Array.from({ length: 84 }, (_, i) => i + 1).every((b) => b in WRITTEN[d])).toBe(true)
  })
})

describe('only my verses', () => {
  it('keeps highlighted verses, or verses inside a note or topic', async () => {
    const { keepMarked, verseKey } = await import('./searchFilters')
    const hits = [{ book: 43, chapter: 3, verse: 16 }, { book: 43, chapter: 3, verse: 17 }, { book: 1, chapter: 1, verse: 1 }]
    const at = (h: (typeof hits)[number]) => h
    expect(keepMarked(hits, at, 'any', new Set(), [])).toHaveLength(3)
    expect(keepMarked(hits, at, 'highlighted', new Set([verseKey(1, 1, 1)]), [])).toEqual([hits[2]])
    expect(keepMarked(hits, at, 'mine', new Set(), [{ book: 43, chapter: 3, verseStart: 17, verseEnd: 21 }])).toEqual([hits[1]])
  })
})
