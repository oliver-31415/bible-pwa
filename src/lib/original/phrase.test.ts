import { describe, expect, it } from 'vitest'
import { closestMarks, findPhrase, lookUp, phraseOf, withPrepositions, wordKey, written } from './phrase'
import type { Word } from './worker'
// Strong's numbers and grammar codes of real verses, with what a separate implementation found in them. The Android
// app is tested against the same file.
import fixture from './phrase.fixture.json'

const word = (n: number, text: string, strong: string, morph: string, gloss = ''): Word => ({ verse: 1, n, text, translit: '', strong, morph, gloss })
const verse = (words: string[]) => words.map((w, i) => word(i + 1, `w${i + 1}`, w.split(' ')[0], w.split(' ')[1]))

describe('phrases in the original', () => {
  it('counts a word’s senses as one, and different words apart', () => {
    expect(wordKey('H1697G')).toBe('H1697')
    expect(wordKey('H2617A')).toBe('H2617A')
    expect(wordKey('H3069')).toBe(wordKey('H3068G'))
  })

  it('makes the same phrases and finds them in the same places as the reference', () => {
    for (const c of fixture) {
      const verses = c.verses as unknown as Record<string, { words: string[]; found: number[] }>
      const p = phraseOf(verse(verses[c.source].words), new Set(c.chosen), c.name)!
      expect({ keys: p.keys, preps: p.preps, gaps: p.gaps }, c.name).toEqual({ keys: c.keys, preps: c.preps, gaps: c.gaps })
      for (const [ref, v] of Object.entries(verses)) {
        const f = findPhrase(verse(v.words), p)
        expect([f.order.length, f.near.length, f.verse.length], `${c.name} ${ref}`).toEqual(v.found)
      }
    }
  })

  it('leaves the little words out, unless they are all there is', () => {
    const v = [word(1, 'ὁ', 'G3588', 'T-NSM'), word(2, 'α', 'G0001', 'N-NSM'), word(3, 'καί', 'G2532', 'CONJ'), word(4, 'β', 'G0002', 'N-NSM')]
    expect(phraseOf(v, new Set([1, 2, 3, 4]), 'the a and b')!.keys).toEqual(['G0001', 'G0002'])
    expect(phraseOf(v, new Set([1, 2]), 'the a')).toBeNull()
    expect(phraseOf(v, new Set([2, 4]), ' “a and b,” ')).toMatchObject({ text: 'α καί β', english: 'a and b' })
  })

  it('adds a preposition that goes with a matched word', () => {
    const v = [word(1, 'ἐν', 'G1722', 'PREP', 'in'), word(2, 'τῷ', 'G3588', 'T-DSM', 'the'), word(3, 'α', 'G0001', 'N-DSM', 'house'), word(4, 'ἐν', 'G1722', 'PREP', 'in'), word(5, 'β', 'G0002', 'N-DSM', 'town')]
    expect([...withPrepositions('in the house', v, [3])].sort()).toEqual([1, 3])
    expect([...withPrepositions('the house', v, [3])]).toEqual([3])
  })

  it('looks up words chosen in the original: a phrase, or the one that says something', () => {
    const v = [word(1, 'α', 'G0001', 'N-DSN', 'work'), word(2, 'τοῦ', 'G3588', 'T-GSM', 'of the'), word(3, 'β', 'G0002', 'N-GSM', '[the] miller')]
    expect(lookUp(v, new Set([1, 2, 3])).phrase).toMatchObject({ keys: ['G0001', 'G0002'], english: 'work of the the miller' })
    expect(lookUp(v, new Set([2, 3])).word?.n).toBe(3)
    expect(lookUp(v, new Set([2])).word?.n).toBe(2)
    expect(lookUp(v, new Set())).toEqual({ word: undefined })
  })

  it('writes the words out, leaving out a long stretch between them', () => {
    const v = ['a', 'b', 'c', 'd', 'e', 'f', 'g־', 'h'].map((text) => ({ text }))
    expect(written(v, [0, 2])).toBe('a b c')
    expect(written(v, [0, 5])).toBe('a … f')
    expect(written(v, [6, 7])).toBe('g־h')
    expect(written(v, [5, 6])).toBe('f g')
  })

  it('marks the words that belong together', () => {
    const text = 'Keep at the king’s mill, for the king himself walks to the mill of the king'
    const at = (w: string) => [...text.matchAll(new RegExp(w, 'g'))].map((m): [number, number] => [m.index!, m.index! + m[0].length])
    const shown = (r: [number, number][]) => r.map(([a, b]) => `${a}:${text.slice(a, b)}`)
    expect(shown(closestMarks(text, [at('king'), at('mill')], 1))).toEqual(['12:king', '19:mill'])
    expect(shown(closestMarks(text, [at('king'), at('mill')], 2))).toEqual(['12:king', '19:mill', '59:mill', '71:king'])
    // Nothing for one of the words: the others are still marked.
    expect(shown(closestMarks(text, [at('mill'), []], 1))).toEqual(['19:mill'])
    expect(closestMarks(text, [[], []], 1)).toEqual([])
  })
})
