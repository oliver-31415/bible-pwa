// Which original words stand behind selected English words, and the word-selection helpers. A port of the Android
// app's OriginalMatch and WordSelection. For the ESV the answer is exact: its tagging says which Strong's number each
// of its words translates. For other translations it's a likely guess, scoring each word of the verse by how well its
// gloss in this verse, its lexicon gloss and the BSB's renderings of it match each selected word.

import type { Entry, Word } from './worker'

/** Selected words: from character `start` of verse `startVerse` to just before character `end` of verse `endVerse`. */
export interface WordSpan { startVerse: number; start: number; endVerse: number; end: number }

/** The part of `verse`'s text (of `length` characters) inside the span, as [from, to), or null if none. */
export function within(span: WordSpan, verse: number, length: number): [number, number] | null {
  if (verse < span.startVerse || verse > span.endVerse) return null
  // Clamped, so a span can't reach past a verse even if its text has changed under it.
  const from = Math.min(Math.max(verse === span.startVerse ? span.start : 0, 0), length)
  const to = Math.min(Math.max(verse === span.endVerse ? span.end : length, 0), length)
  return to > from ? [from, to] : null
}

const letterOrDigit = /[\p{L}\p{N}]/u
const wordChar = /[\p{L}\p{N}\p{M}'’]/u

/**
 * The word around character `offset` of `text`, as [from, to): letters and digits, with the apostrophes inside them.
 * Off a word (a space, a comma, an opening quotation mark) it's the nearest word before, or failing that after.
 */
export function wordAround(text: string, offset: number): [number, number] {
  if (!text) return [0, 0]
  let o = Math.min(Math.max(offset, 0), text.length - 1)
  if (!letterOrDigit.test(text[o])) {
    let found = -1
    for (let i = o; i >= 0; i--) if (letterOrDigit.test(text[i])) { found = i; break }
    if (found < 0) for (let i = o; i < text.length; i++) if (letterOrDigit.test(text[i])) { found = i; break }
    if (found < 0) return [o, o + 1]
    o = found
  }
  let from = o
  let to = o + 1
  while (from > 0 && wordChar.test(text[from - 1])) from--
  while (to < text.length && wordChar.test(text[to])) to++
  // Apostrophes only inside a word: not a closing quotation mark after it, or an opening one before.
  while (from < to && /['’]/.test(text[from])) from++
  while (to > from && /['’]/.test(text[to - 1])) to--
  return [from, to]
}

/** The span from the word at `anchor` to the word at `to`, in whichever order they fall. */
export function spanBetween(anchor: [number, [number, number]], to: [number, [number, number]]): WordSpan {
  const [av, aw] = anchor
  const [tv, tw] = to
  return tv > av || (tv === av && tw[0] >= aw[0])
    ? { startVerse: av, start: aw[0], endVerse: tv, end: tw[1] }
    : { startVerse: tv, start: tw[0], endVerse: av, end: aw[1] }
}

/** The ESV's words as its tagging counts them, as [from, to) of the verse text: runs of plain letters. */
export function esvWords(text: string): [number, number][] {
  return [...text.matchAll(/[A-Za-z]+/g)].map((m) => [m.index!, m.index! + m[0].length])
}

/** Small words English needs that a lone original word rarely translates. */
export const stopWords = new Set([
  'the', 'a', 'an', 'and', 'of', 'to', 'in', 'that', 'for', 'on', 'with', 'as', 'by', 'at', 'from', 'is', 'was', 'be', 'it', 'this',
  'his', 'her', 'their', 'its', 'but', 'or', 'so', 'then', 'which', 'who', 'whom', 'into', 'upon', 'unto', 'are', 'were',
  'he', 'she', 'me', 'my', 'i', 'you', 'your', 'we', 'us', 'our', 'they', 'them', 'him', 'have', 'has', 'had', 'do', 'does',
  'did', 'will', 'shall', 'been', 'there', 'those', 'these', 'am',
])

const englishWord = /\p{L}+(?:['’]\p{L}+)?/gu

/**
 * The words of an English selection, lower case, each with where it falls in the verse (0 at the start, 1 at the
 * end). Small words are left out unless they're all that was selected.
 */
export function englishWords(text: string, from = 0, to = 1): [string, number][] {
  const all = [...text.matchAll(englishWord)].map((m): [string, number] => [
    m[0].toLowerCase().replace(/’/g, "'"),
    from + ((to - from) * (m.index! + m.index! + m[0].length - 1)) / 2 / Math.max(text.length, 1),
  ])
  const kept = all.filter(([w]) => !stopWords.has(w))
  return kept.length ? kept : all
}

/** "loved", "loves", "loving" all count as "love". */
export function stem(word: string): string {
  let w = word.toLowerCase()
  if (w.endsWith("'s") || w.endsWith('’s')) w = w.slice(0, -2)
  let cut = w
  if (w.length > 5 && w.endsWith('ing')) cut = w.slice(0, -3)
  else if (w.length > 4 && w.endsWith('ied')) cut = w.slice(0, -3) + 'y'
  else if (w.length > 4 && w.endsWith('ies')) cut = w.slice(0, -3) + 'y'
  else if (w.length > 4 && w.endsWith('ed')) cut = w.slice(0, -2)
  else if (w.length > 4 && w.endsWith('es')) cut = w.slice(0, -2)
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) cut = w.slice(0, -1)
  // One silent e, so "love" meets "loved": not "see" to "s".
  return cut.length > 3 && cut.endsWith('e') ? cut.slice(0, -1) : cut
}

function stems(text: string) {
  return new Set([...text.toLowerCase().matchAll(englishWord)].map((m) => stem(m[0])))
}

/**
 * For each selected English word, the best original word in the verse (by its number) and how sure the match is
 * (0–1), leaving out words that don't score well enough to suggest.
 */
export function likely(
  selected: [string, number][],
  words: Word[],
  lexicon: Record<string, Entry>,
  renderings: Record<string, [string, number][]>,
): Map<number, number> {
  const best = new Map<number, number>()
  for (const [english, at] of selected) {
    const s = stem(english)
    let top: [number, number] | null = null
    words.forEach((w, i) => {
      let score = 0
      if (stems(w.gloss).has(s)) score += 3
      const e = lexicon[w.strong]
      if (e && stems(e.gloss).has(s)) score += 2
      const r = renderings[w.strong]
      if (r) {
        // How often the BSB renders this word so: a word it mostly renders this way counts nearly as much as a gloss.
        const total = Math.max(r.reduce((a, x) => a + x[1], 0), 1)
        const share = r.filter((x) => stems(x[0]).has(s)).reduce((a, x) => a + x[1], 0) / total
        score += 4 * share
      }
      if (score <= 0) return
      // Of words that match equally, the one nearer where the English falls ("God" twice in John 1:1).
      score -= 0.5 * Math.abs(i / Math.max(words.length, 1) - at)
      if (score > (top?.[1] ?? 0)) top = [w.n, score]
    })
    if (!top) continue
    const [n, score] = top as [number, number]
    if (score >= 1.5) best.set(n, Math.max(best.get(n) ?? 0, Math.min(Math.max(score / 9, 0), 1)))
  }
  return best
}

/**
 * STEP's glosses mark words English has no word for in angle brackets: "<obj>" for the object marker, "<.and <obj"
 * for "and" with it, "<the>" for an article. Said in words instead.
 */
export function plainGloss(gloss: string) {
  return gloss.replace(/<\.?obj\.?>?/g, 'object marker').replace(/<\./g, '').replace(/[<>]/g, '').trim()
}

/** Daniel 2:4b–7:28, Ezra 4:8–6:18 and 7:12–26, Jeremiah 10:11 are in Aramaic, which STEP marks with an A. */
export function isAramaic(words: Word[]) {
  return words.length > 0 && words.filter((w) => w.morph.startsWith('A')).length * 2 > words.length
}
