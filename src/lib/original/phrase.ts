// Finding a phrase in the original: the Hebrew, Aramaic or Greek words behind selected English ones, and every verse
// that has the same words together. Words are compared by dictionary word, so any form of them counts ("works of the
// Lord" with "work of the Lord"), and little words (the article, "and", the object marker, "of him") neither have to
// match nor count as distance. Kept in step with the Android app's OriginalPhrase.kt: phrase.fixture.json tests both.

import type { Word } from './worker'

export interface Phrase {
  /** Each word's dictionary word, in the original's order; a little word (see `small`) has a * after it. */
  keys: string[]
  /** Which of them are prepositions: one has to come just before what it governs, whatever the order asked for. */
  preps: boolean[]
  /** How many other words come between each word and the next where it was chosen: as many may elsewhere. */
  gaps: number[]
  /** As it's written where it was chosen. */
  text: string
  /** The English words chosen. */
  english: string
}

/** Where a phrase's words have to be: as chosen, close together in any order, or anywhere in one verse. */
export type Together = 'order' | 'near' | 'verse'

type Token = Pick<Word, 'n' | 'text' | 'strong' | 'morph'>

/**
 * The dictionary word a Strong's number belongs to. STEP numbers a word's senses with letters from G on ("H1697G"
 * word, "H1697I" thing), which count as one here; A to F tell different words apart. The divine name has two numbers,
 * by how its vowels are written. "Today" keeps its own number: "today the Lord" isn't "the day of the Lord".
 */
export function wordKey(strong: string): string {
  if (strong === 'H3069') return 'H3068'
  if (strong === 'H3117L') return strong
  return strong.length === 6 && strong[5] >= 'G' && strong[5] <= 'Z' ? strong.slice(0, 5) : strong
}

/** The article, conjunctions, relatives, the object marker, and pronouns other than as subject. */
function small(w: Token): boolean {
  return /^(T-|R-|S-|CONJ|PRT(?!-N)|P-\d?[GDA])/.test(w.morph) || /^[HA](To|Tc|Tr|C$)/.test(w.morph) || w.strong === 'H0853' || w.strong.startsWith('H903')
}
/** What a word is looked for by: a little word only finds little ones, so "I am" doesn't find "with me is". */
const keyOf = (w: Token) => wordKey(w.strong) + (small(w) ? '*' : '')
/** Never worth looking for, even alone with one other word. */
const never = (w: Token) => w.morph.startsWith('T-') || w.strong === 'H0853' || !w.strong
const preposition = (w: Token) => w.morph.startsWith('PREP') || w.morph === 'HR' || w.morph === 'AR'

/** English prepositions, which matching by meaning leaves out as too common to place on their own. */
const englishPreps = new Set([
  'in', 'into', 'to', 'toward', 'towards', 'from', 'by', 'with', 'for', 'on', 'upon', 'through', 'before', 'after', 'under', 'against',
  'among', 'out', 'at', 'over', 'between', 'without', 'behind', 'until', 'according', 'concerning', 'about',
])

/**
 * Prepositions of the original that go with words already matched by meaning: the ones just before a matched word
 * (the article aside) whose meaning here is among the English chosen, such as ἐν for "in Christ".
 */
export function withPrepositions(english: string, words: Word[], matched: Iterable<number>): Set<number> {
  const out = new Set(matched)
  const chosen = new Set([...english.toLowerCase().matchAll(/\p{L}+/gu)].map((m) => m[0]).filter((w) => englishPreps.has(w)))
  if (!chosen.size) return out
  for (let i = words.length - 2; i >= 0; i--) {
    if (!preposition(words[i])) continue
    let next = i + 1
    while (next < words.length - 1 && words[next].morph.startsWith('T-')) next++
    if (!out.has(words[next].n)) continue
    if ([...words[i].gloss.toLowerCase().matchAll(/\p{L}+/gu)].some((m) => chosen.has(m[0]))) out.add(words[i].n)
  }
  return out
}

/** The phrase the `chosen` words of a verse make, or null when there aren't two to look for. */
export function phraseOf(words: Token[], chosen: ReadonlySet<number>, english: string): Phrase | null {
  const all = words.filter((w) => chosen.has(w.n) && !never(w))
  const big = all.filter((w) => !small(w))
  const picked = big.length >= 2 ? big : all
  if (picked.length < 2) return null
  const keys = picked.map(keyOf)
  const counted = countedWords(words, keys)
  const at = picked.map((w) => counted.findIndex((c) => words[c].n === w.n))
  const preps = picked.map(preposition)
  const gaps = at.slice(1).map((p, i) => p - at[i] - 1)
  return {
    keys, preps, gaps,
    text: written(words, picked.map((w) => words.indexOf(w))),
    english: english.replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''),
  }
}

/** The indexes of a verse's words that count as distance: all but the little ones, unless they're being looked for. */
function countedWords(words: Token[], keys: string[]): number[] {
  return words.flatMap((w, i) => (!small(w) || keys.includes(keyOf(w)) ? [i] : []))
}

/** Each place the phrase comes in a verse, as the indexes of its words, for each way of asking. */
export function findPhrase(words: Token[], p: Phrase): Record<Together, number[][]> {
  const at = countedWords(words, p.keys)
  const key = at.map((i) => keyOf(words[i]))
  const n = p.keys.length

  const inOrder = (from: number): number[] | null => {
    if (key[from] !== p.keys[0]) return null
    const go = (i: number, last: number): number[] | null => {
      if (i === n) return []
      for (let j = last + 1; j < Math.min(key.length, last + 2 + p.gaps[i - 1]); j++) {
        if (key[j] !== p.keys[i]) continue
        const rest = go(i + 1, j)
        if (rest) return [j, ...rest]
      }
      return null
    }
    const rest = go(1, from)
    return rest && [from, ...rest]
  }
  // Close together: room for a word more between each two, though not after a preposition.
  const reach = n + p.gaps.reduce((a, g, i) => a + (p.preps[i] ? g : Math.max(1, g)), 0)
  const anyOrder = (from: number): number[] | null => {
    if (!p.keys.includes(key[from])) return null
    const to = Math.min(key.length, from + reach)
    const go = (used: number[]): number[] | null => {
      const i = used.length
      if (i === n) return used
      for (let j = from; j < to; j++) {
        if (key[j] !== p.keys[i] || used.includes(j)) continue
        if (i && p.preps[i - 1] && !(j > used[i - 1] && j <= used[i - 1] + 1 + p.gaps[i - 1])) continue
        const all = go([...used, j])
        if (all) return all
      }
      return null
    }
    return go([])
  }
  const every = (find: (from: number) => number[] | null) => {
    const out: number[][] = []
    for (let from = 0; from < key.length; from++) {
      const hit = find(from)
      if (!hit) continue
      out.push(hit.map((j) => at[j]).sort((a, b) => a - b))
      from = Math.max(...hit)
    }
    return out
  }
  const order = every(inOrder)
  const near = every(anyOrder)
  // Anywhere: the first of each, or where they're closest if they do come together.
  let verse: number[][] = []
  if (near.length) verse = [near[0]]
  else {
    const used: number[] = []
    for (const k of p.keys) {
      const j = key.findIndex((x, i) => x === k && !used.includes(i))
      if (j >= 0) used.push(j)
    }
    if (used.length === n) verse = [used.map((j) => at[j]).sort((a, b) => a - b)]
  }
  return { order, near, verse }
}

/**
 * What to look for when `chosen` words are picked in the original itself: a phrase, or when only one of them says
 * something ("of the Lord"), that word.
 */
export function lookUp(words: Word[], chosen: ReadonlySet<number>): { phrase?: Phrase; word?: Word } {
  const here = words.filter((w) => chosen.has(w.n))
  const phrase = phraseOf(words, chosen, meaning(here))
  if (phrase) return { phrase }
  const known = here.filter((w) => w.strong)
  return { word: known.find((w) => !small(w) && !never(w)) ?? known.find((w) => !never(w)) ?? known[0] }
}

/** What words say one after another, from their meanings in this verse. */
export function meaning(words: Word[]): string {
  return words
    .filter((w) => w.strong !== 'H0853')
    .map((w) => w.gloss.replace(/<\./g, '').replace(/[[\]<>]/g, '').trim())
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Words of a verse as written, from the first of `at` to the last; a long stretch between two of them is left out. */
export function written(words: Pick<Token, 'text'>[], at: number[]): string {
  return joined(shownWords(at).map((i) => ({ n: i, text: words[i].text })))
}

/** The indexes `written` shows. */
export function shownWords(at: number[]): number[] {
  return at.flatMap((i, k) => {
    const from = k ? at[k - 1] + 1 : i
    return i - from > 3 ? [i] : Array.from({ length: i - from + 1 }, (_, j) => from + j)
  })
}

/** Words side by side, by their numbers in the verse: a jump in those is shown as one. */
export function joined(line: { n: number; text: string }[]): string {
  return line.map((w, k) => (k ? gap(line[k - 1], w) : '') + w.text).join('').replace(/־$/, '')
}

/** What stands between a word and the next one shown. */
export function gap(before: { n: number; text: string }, after: { n: number }): string {
  return after.n - before.n > 1 ? ' … ' : before.text.endsWith('־') ? '' : ' '
}

/**
 * Of the English words that could translate each word of a phrase, the ones that belong together: the closest set with
 * one for every word (that has any), and as many such sets as the phrase comes `times`. Without this, "the work of the
 * Lord … in the Lord" would mark both.
 */
export function closestMarks(text: string, byWord: [number, number][][], times: number): [number, number][] {
  const marks = byWord
    .flatMap((ranges, word) => {
      // Neighbours for the same word are one: "God" and "s" of "God's", or a word said three times over.
      const merged: { from: number; to: number; parts: [number, number][]; word: number }[] = []
      for (const r of ranges) {
        const last = merged[merged.length - 1]
        if (last && !/\p{L}/u.test(text.slice(last.to, r[0]))) {
          last.to = r[1]
          last.parts.push(r)
        } else merged.push({ from: r[0], to: r[1], parts: [r], word })
      }
      return merged
    })
    .sort((a, b) => a.from - b.from || a.word - b.word)
  const need = new Set(marks.map((m) => m.word)).size
  const left = marks.slice()
  const out: [number, number][] = []
  for (let t = 0; t < times && left.length; t++) {
    let best: [number, number] | null = null
    for (let i = 0; i < left.length; i++) {
      const seen = new Set<number>()
      let to = 0
      for (let j = i; j < left.length; j++) {
        seen.add(left[j].word)
        to = Math.max(to, left[j].to)
        if (seen.size < need) continue
        const span = to - left[i].from
        if (!best || span < Math.max(...left.slice(best[0], best[1] + 1).map((m) => m.to)) - left[best[0]].from) best = [i, j]
        break
      }
    }
    if (!best) break
    for (const m of left.splice(best[0], best[1] - best[0] + 1)) out.push(...m.parts)
  }
  const seen = new Set<number>()
  return out.filter((r) => !seen.has(r[0]) && seen.add(r[0])).sort((a, b) => a[0] - b[0])
}
