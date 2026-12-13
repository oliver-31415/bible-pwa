import { describe, expect, it } from 'vitest'
import {
  strongLabel,
  baseStrong,
  couldLookupOriginal,
  filterableRenderings,
  findLexiconCandidates,
  fold,
  formatWordNote,
  groupAndRankLexicon,
  indexLexicon,
  matchesRendering,
  mergeRenderings,
  parseStrong,
  renderingStems,
  seedNoteText,
} from './study'

// Synthetic entries and sentences only: no scripture text in the repository.
describe('fold', () => {
  it('normalises Hebrew, Greek and transliterations', () => {
    expect(fold('hesed')).toBe('hesed')
    expect(fold('chesed')).toBe('hesed')
    expect(fold('ḥesed')).toBe('hesed')
    expect(fold('che.sed')).toBe('hesed')
    expect(fold('khesed')).toBe('hesed')
    expect(fold('ne.phesh')).toBe('nefesh')
    expect(fold('nefesh')).toBe('nefesh')
    expect(fold('agapē')).toBe('agape')
    expect(fold('agape')).toBe('agape')
    expect(fold('ru.ach')).toBe('ruah')
    expect(fold('ruach')).toBe('ruah')
    expect(fold('λόγος')).toBe('λογοσ')
    expect(fold('λογος')).toBe('λογοσ')
    expect(fold('חֶ֫סֶד')).toBe('חסד')
    expect(fold("ba.ra'")).toBe('bara')
    expect(fold('ben-che.sed')).toBe('benhesed')
    expect(fold('ʼelōhîm')).toBe('elohim')
    expect(fold('ʾelōhîm')).toBe('elohim')
    expect(fold('ʿālam')).toBe('alam')
  })
})

describe('Strong’s parsing', () => {
  it('parses and normalises valid codes', () => {
    expect(parseStrong('G26')).toEqual({ base: 'G0026', sense: '', full: 'G0026' })
    expect(parseStrong('g0026')).toEqual({ base: 'G0026', sense: '', full: 'G0026' })
    expect(parseStrong(' H2617 ')).toEqual({ base: 'H2617', sense: '', full: 'H2617' })
    expect(parseStrong('h02617a')).toEqual({ base: 'H2617', sense: 'A', full: 'H2617A' })
    expect(parseStrong('H5315g')).toEqual({ base: 'H5315', sense: 'G', full: 'H5315G' })
    expect(baseStrong('H2617B')).toBe('H2617')
  })

  it('rejects non-Strong strings', () => {
    expect(parseStrong('')).toBeNull()
    expect(parseStrong('G')).toBeNull()
    expect(parseStrong('G12345')).toBeNull()
    expect(parseStrong('X26')).toBeNull()
    expect(parseStrong('G26AB')).toBeNull()
    expect(parseStrong('John 3')).toBeNull()
  })

  it('filters out ineligible queries cheaply', () => {
    expect(couldLookupOriginal('G26')).toBe(true)
    expect(couldLookupOriginal('λόγος')).toBe(true)
    expect(couldLookupOriginal('hesed')).toBe(true)
    expect(couldLookupOriginal('ben hesed')).toBe(true)
    expect(couldLookupOriginal('the')).toBe(false)
    expect(couldLookupOriginal('one two three')).toBe(false)
    expect(couldLookupOriginal('John 3')).toBe(false)
  })
})

describe('lexicon matching, grouping and ranking', () => {
  const sample = indexLexicon([
    { strong: 'H2617B', lemma: 'חֶ֫סֶד', translit: 'che.sed', gloss: 'kindness: shame' },
    { strong: 'H2617A', lemma: 'חֶ֫סֶד', translit: 'che.sed', gloss: 'kindness: mercy' },
    { strong: 'H2618', lemma: 'חֶ֫סֶד', translit: 'che.sed', gloss: 'Hesed' },
    { strong: 'G0026', lemma: 'ἀγάπη', translit: 'agapē', gloss: 'love' },
    { strong: 'G0027', lemma: 'ἀγαπητός', translit: 'agapētos', gloss: 'beloved' },
    { strong: 'G0028', lemma: 'ἀγαπητός', translit: 'agapētos', gloss: 'unused' },
    { strong: 'G3056', lemma: 'λόγος', translit: 'logos', gloss: 'word' },
    { strong: 'G3057', lemma: 'λόγχη', translit: 'lonchē', gloss: 'spear' },
  ])
  const counts: Record<string, number> = {
    H2617A: 245,
    H2617B: 2,
    H2618: 1,
    G0026: 114,
    G0027: 61,
    G0028: 0,
    G3056: 330,
    G3057: 1,
  }

  it('merges senses by base number + folded lemma and trims colon gloss', () => {
    const hits = groupAndRankLexicon(findLexiconCandidates('hesed', sample), counts)
    expect(hits).toHaveLength(2)
    expect(hits[0]).toEqual({
      strongs: ['H2617A', 'H2617B'],
      lemma: 'חֶ֫סֶד',
      translit: 'chesed',
      gloss: 'kindness',
      uses: 247,
      exact: true,
    })
    expect(hits[1].strongs).toEqual(['H2618'])
    expect(hits[1].uses).toBe(1)
  })

  it('matches Strong’s with or without a sense letter', () => {
    const all = groupAndRankLexicon(findLexiconCandidates('H2617', sample), counts)
    expect(all.map((h) => h.strongs)).toEqual([['H2617A', 'H2617B']])

    const one = groupAndRankLexicon(findLexiconCandidates('H2617b', sample), counts)
    expect(one.map((h) => h.strongs)).toEqual([['H2617B']])
    expect(one[0].gloss).toBe('kindness: shame')
  })

  it('ranks exact before prefix and drops zero-use rows', () => {
    const hits = groupAndRankLexicon(findLexiconCandidates('agape', sample), counts)
    expect(hits.map((h) => h.strongs)).toEqual([['G0026'], ['G0027']])
    expect(hits[0].exact).toBe(true)
    expect(hits[1].exact).toBe(false)
  })

  it('matches Greek script without accents and ignores final sigma differences', () => {
    const hits = groupAndRankLexicon(findLexiconCandidates('λογος', sample), counts)
    expect(hits).toHaveLength(1)
    expect(hits[0].strongs).toEqual(['G3056'])

    const prefix = groupAndRankLexicon(findLexiconCandidates('λογ', sample), counts)
    expect(prefix.map((h) => h.strongs)).toEqual([['G3056'], ['G3057']])
  })

  it('does not prefix-match 4-letter transliterations', () => {
    // 4 folded letters: exact only, not prefix.
    const hits = groupAndRankLexicon(findLexiconCandidates('agap', sample), counts)
    expect(hits).toEqual([])
  })
})

describe('rendering filters', () => {
  it('merges counts across senses and keeps >= 2% renderings under 1500 verses', () => {
    const merged = mergeRenderings(
      {
        H7307G: [['spirit', 172], ['mind', 2]],
        H7307H: [['wind', 77], ['breath', 30], ['winds', 8]],
        H7307J: [['spirit', 4]],
      },
      ['H7307G', 'H7307H', 'H7307J'],
    )
    expect(merged[0]).toEqual(['spirit', 176])
    const keep = filterableRenderings(merged, 350)
    // "winds" filters exactly as "wind" does, so it's folded into it.
    expect(keep).toEqual([['spirit', 176], ['wind', 85], ['breath', 30]])
    // Too many verses (e.g. article): skipped.
    expect(filterableRenderings(merged, 1501)).toEqual([])
    // Fewer than 2 qualifying renderings: skipped.
    expect(filterableRenderings([['love', 112], ['beloved', 1]], 110)).toEqual([])
  })

  it('matches content stems against ESV marked words or non-ESV verse text', () => {
    expect(renderingStems('according to your loving devotion')).toEqual(['accord', 'lov', 'devotion'])

    const text = 'The strong winds blew across the dry road while the sailor felt brave.'
    const windsAt = text.indexOf('winds')
    const marks: [number, number][] = [[windsAt, windsAt + 5]]
    expect(matchesRendering(text, marks, true, 'wind')).toBe(true)
    expect(matchesRendering(text, marks, true, 'road')).toBe(false)
    // In a non-ESV translation, any word in the verse text counts.
    expect(matchesRendering(text, undefined, false, 'road')).toBe(true)
    expect(matchesRendering(text, undefined, false, 'harbor')).toBe(false)
    expect(matchesRendering(null, marks, true, 'wind')).toBe(false)
  })
})

describe('word card copy and note text', () => {
  it('formats word text with lemma/gloss differences and dotless translit', () => {
    expect(
      formatWordNote(
        { text: 'ἠγάπησεν', translit: 'ē.ga.pē.sen', gloss: 'loved' },
        { lemma: 'ἀγαπάω', gloss: 'to love' },
      ),
    ).toBe('ἠγάπησεν (ēgapēsen) — loved; from ἀγαπάω, to love')

    // Same word, different lexicon gloss.
    expect(
      formatWordNote(
        { text: 'חֶ֫סֶד', translit: 'che.sed', gloss: 'steadfast love' },
        { lemma: 'חֶ֫סֶד', gloss: 'kindness' },
      ),
    ).toBe('חֶ֫סֶד (chesed) — steadfast love; kindness')

    // Same word, same gloss: no redundant suffix.
    expect(
      formatWordNote(
        { text: 'λόγος', translit: 'lo.gos', gloss: 'word' },
        { lemma: 'λόγος', gloss: 'Word' },
      ),
    ).toBe('λόγος (logos) — word')

    // Angle-bracket gloss cleaned via plainGloss.
    expect(
      formatWordNote(
        { text: 'אֵת', translit: 'et', gloss: '<obj>' },
        { lemma: 'אֵת', gloss: 'object marker' },
      ),
    ).toBe('אֵת (et) — object marker')
  })

  it('seeds new notes with trailing space and appends to existing notes on a new line', () => {
    expect(seedNoteText('', 'λόγος (logos) — word')).toBe('λόγος (logos) — word ')
    expect(seedNoteText('First thought  ', 'λόγος (logos) — word')).toBe('First thought\nλόγος (logos) — word ')
  })
})

describe('strongLabel', () => {
  it('names the base number without sense letters or padding', () => {
    expect(strongLabel(['H7307G', 'H7307H'])).toBe('H7307')
    expect(strongLabel(['G0026'])).toBe('G26')
    expect(strongLabel([])).toBe('')
  })
})
