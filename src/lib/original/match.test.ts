import { describe, expect, it } from 'vitest'
import { englishWords, esvWords, likely, plainGloss, spanBetween, stem, within, wordAround } from './match'
import type { Word } from './worker'

// Synthetic sentences only: no Bible text in the repository.
describe('word selection', () => {
  it('finds the word around a point', () => {
    const text = 'So Anna walked the long road, and she sang all the way,'
    const at = (o: number) => text.slice(...wordAround(text, o))
    expect(at(9)).toBe('walked')
    // A comma or space on its own falls back to the word before it.
    expect(at(28)).toBe('road')
    expect(at(29)).toBe('road')
    // An opening quotation mark gives the first word.
    const quoted = '“Come here'
    expect(quoted.slice(...wordAround(quoted, 0))).toBe('Come')
    // Apostrophes inside a word stay; quotation marks around it don't.
    const own = 'the miller’s cart'
    expect(own.slice(...wordAround(own, 6))).toBe('miller’s')
    const closing = 'he said ‘wait’ twice'
    expect(closing.slice(...wordAround(closing, 10))).toBe('wait')
  })

  it('orders and clamps spans', () => {
    // Dragged backwards, the span still runs from the earlier word to the later one.
    expect(spanBetween([16, [11, 16]], [16, [4, 7]])).toEqual({ startVerse: 16, start: 4, endVerse: 16, end: 16 })
    expect(spanBetween([16, [11, 16]], [17, [0, 3]])).toEqual({ startVerse: 16, start: 11, endVerse: 17, end: 3 })
    const span = { startVerse: 16, start: 11, endVerse: 17, end: 3 }
    expect(within(span, 16, 30)).toEqual([11, 30])
    expect(within(span, 17, 40)).toEqual([0, 3])
    expect(within(span, 18, 40)).toBeNull()
  })
})

describe('matching', () => {
  it('counts words as the ESV tagging does', () => {
    const text = 'the KING’s well-made cart—and 12 more'
    expect(esvWords(text).map((r) => text.slice(...r))).toEqual(['the', 'KING', 's', 'well', 'made', 'cart', 'and', 'more'])
  })

  it('reads English words and stems', () => {
    expect(englishWords('For Anna so liked the town').map((w) => w[0])).toEqual(['anna', 'liked', 'town'])
    // Only small words selected: they're kept.
    expect(englishWords('not').map((w) => w[0])).toEqual(['not'])
    expect(stem('sees')).toBe('see')
    expect(stem('loved')).toBe(stem('love'))
    expect(stem('loving')).toBe(stem('love'))
    expect(stem('cities')).toBe(stem('city'))
  })

  it('says glosses in words', () => {
    expect(plainGloss('<.obj>')).toBe('object marker')
    expect(plainGloss('<.and <obj')).toBe('and object marker')
    expect(plainGloss('<the>')).toBe('the')
    expect(plainGloss('he made')).toBe('he made')
  })

  it('finds the likely words', () => {
    const w = (n: number, strong: string, gloss: string): Word => ({ verse: 1, n, text: `w${n}`, translit: '', strong, morph: '', gloss })
    const words = [w(1, 'G1', 'thus'), w(2, 'G2', 'for'), w(3, 'G3', 'loved'), w(5, 'G5', 'Anna'), w(7, 'G7', 'town')]
    const lexicon = { G3: { strong: 'G3', lemma: '', translit: '', gloss: 'to love', definition: '' } }
    const renderings: Record<string, [string, number][]> = { G7: [['town', 160], ['village', 1]] }
    const m = likely(englishWords('Anna so loved the town'), words, lexicon, renderings)
    expect([...m.keys()].sort()).toEqual([3, 5, 7])
    expect([...m.values()].every((v) => v >= 0 && v <= 1)).toBe(true)
  })
})
