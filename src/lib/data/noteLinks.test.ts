import { describe, expect, it } from 'vitest'
import { findNoteLinks, refEnd, refStart } from './noteLinks'

describe('NoteLinks', () => {
  it('finds references in free text', () => {
    const text = 'Compare Rom 5:8 and 1 John 4:9–10, also Psalm 23 and jude 24. See ex 5 later.'
    const found = findNoteLinks(text)
    expect(found.map((r) => [r.book, refStart(r)])).toEqual([
      [45, 5008],
      [62, 4009],
      [19, 23000],
      [65, 1024],
    ])
    expect(refEnd(found[1])).toBe(4010)
    expect(text.slice(found[0].start, found[0].end)).toBe('Rom 5:8')
    expect(text.slice(found[1].start, found[1].end)).toBe('1 John 4:9–10')
    expect(findNoteLinks('Romans is long. The 5 of us.')).toEqual([])
  })

  it('allows two-letter abbreviations when a verse is present', () => {
    const found = findNoteLinks('See ex 3:14 and re 21:1.')
    expect(found.map((r) => [r.book, r.chapter, r.verseStart, r.verseEnd])).toEqual([
      [2, 3, 14, 14],
      [66, 21, 1, 1],
    ])
  })
})
