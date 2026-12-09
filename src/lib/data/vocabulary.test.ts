import { describe, expect, it } from 'vitest'
import { repeatsOpening } from './headings'
import { findNoteLinks, refEnd, refStart } from './noteLinks'
import { buildQuery, createVocabulary, distance, fold, ftsQuery } from './vocabulary'

describe('Vocabulary', () => {
  const words = createVocabulary({
    righteous: 300,
    righteousness: 250,
    rightly: 5,
    faith: 240,
    faithful: 80,
    love: 500,
    live: 400,
    shepherd: 90,
    heard: 600,
    shepherds: 40,
  })

  it('computes OSA edit distance with early cutoff', () => {
    expect(distance('shepard', 'shephard', 2)).toBe(1)
    expect(distance('fiath', 'faith', 2)).toBe(1) // a swap counts once
    expect(distance('abc', 'xyz', 2)).toBe(3) // stops past the limit
  })

  it('leaves known words alone', () => {
    expect(words.has('faith', false)).toBe(true)
    expect(words.has('righteo', true)).toBe(true)
    expect(words.has('righteo', false)).toBe(false)
  })

  it('suggests close spellings', () => {
    expect(words.similar('shepard', false)[0].shown).toBe('shepherd')
    expect(words.similar('fiath', false)[0].shown).toBe('faith')
    // While typing, the start of a word is compared, and the most used full word is shown.
    const typing = words.similar('rightous', true)[0]
    expect(typing.match.startsWith('righteo')).toBe(true)
    expect(typing.shown).toBe('righteous')
    // A common word the same distance away doesn't beat the obvious one.
    expect(words.similar('shepard', true)[0].shown).toBe('shepherd')
    expect(words.similar('lve', false)).toEqual([]) // too short to guess
  })

  it('keeps only the nearest tier and caps two-edit guesses to one', () => {
    const v = createVocabulary({
      covenant: 100,
      covenants: 90,
      covering: 80,
      covenanted: 10,
    })
    // Two edits away from "covenant" ("covnant" is 1 edit; "cvnant" is 2 edits).
    const twoEdits = v.similar('cvnant', false, 3)
    expect(twoEdits).toHaveLength(1)
    expect(twoEdits[0].shown).toBe('covenant')
  })

  it('folds diacritics and builds safe FTS queries', () => {
    expect(fold('Café')).toBe('cafe')
    expect(ftsQuery('love')).toBe('love*')
    expect(ftsQuery('love one another')).toBe('love AND one AND another*')
    expect(ftsQuery('"for God so" loved')).toBe('"for god so" AND loved*')
    expect(ftsQuery('NOT afraid')).toBe('not AND afraid*')
    expect(ftsQuery("God's")).toBe('god*')
    expect(ftsQuery('  "  ')).toBeNull()
    expect(ftsQuery('"love')).toBe('love*')
    expect(ftsQuery("God's love")).toBe('god AND love*')
    expect(ftsQuery('self-control')).toBe('"self control"')
    expect(ftsQuery('Café')).toBe('cafe*')
  })

  it('joins alternatives into the FTS query', () => {
    const q = buildQuery('fiath hope', (w) =>
      w === 'fiath' ? [{ match: 'faith', shown: 'faith' }] : [],
    )
    expect(q).not.toBeNull()
    expect(q!.match).toBe('(fiath OR faith) AND hope*')
    expect(q!.shown).toEqual(['faith'])
  })

  // Mirrors the Headings and NoteLinks cases included in VocabularyTest.kt.
  it('matches Headings and NoteLinks cases from VocabularyTest.kt', () => {
    expect(
      repeatsOpening('The LORD Is My Shepherd', 'The LORD is my shepherd; I shall not want.'),
    ).toBe(true)
    expect(
      repeatsOpening('For God So Loved the World', '“For God so loved the world, that he gave'),
    ).toBe(true)
    expect(repeatsOpening('A Psalm of David.', 'The LORD is my shepherd;')).toBe(false)
    expect(repeatsOpening('Jesus', 'Jesus wept.')).toBe(false)

    const sample = 'Compare Rom 5:8 and 1 John 4:9–10, also Psalm 23 and jude 24. See ex 5 later.'
    const found = findNoteLinks(sample)
    expect(found.map((r) => [r.book, refStart(r)])).toEqual([
      [45, 5008],
      [62, 4009],
      [19, 23000],
      [65, 1024],
    ])
    expect(refEnd(found[1])).toBe(4010)
    expect(sample.slice(found[0].start, found[0].end)).toBe('Rom 5:8')
    expect(findNoteLinks('Romans is long. The 5 of us.')).toEqual([])
  })
})
