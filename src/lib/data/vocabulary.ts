/** A replacement for a misspelt search word: `match` goes into the query, `shown` is what the user sees. */
export interface Alternative {
  match: string
  shown: string
}

/** `match` is the FTS expression; `highlight` the words to mark in results; `shown` the spellings searched instead. */
export interface FtsQuery {
  match: string
  highlight: string[]
  shown: string[]
  /** The words as typed (folded), without the other spellings searched. */
  typed: string[]
}

export interface Vocabulary {
  /** Whether `word` occurs, or when `prefix`, whether any word starts with it. */
  has(word: string, prefix: boolean): boolean
  /**
   * Up to `limit` close spellings: nearest first, then the longest shared start, then the most used.
   * Typos rarely hit the first letter, so candidates must keep it, which also keeps short common
   * words ("heard" for "shepard") out.
   */
  similar(word: string, prefix: boolean, limit?: number): Alternative[]
}

const MARKS = /\p{M}+/gu

/** Lowercases and strips accents, matching the index's `remove_diacritics` tokenizer. */
export function fold(word: string): string {
  return word.toLowerCase().normalize('NFD').replace(MARKS, '')
}

/** Edit distance counting a swap of neighbours as one edit (OSA); stops early past `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const len = b.length + 1
  let prev2 = new Int32Array(len)
  let prev = new Int32Array(len)
  for (let j = 0; j < len; j++) prev[j] = j
  let cur = new Int32Array(len)
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i
    let rowMin = cur[0]
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      if (
        i > 1 &&
        j > 1 &&
        a.charCodeAt(i - 1) === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === b.charCodeAt(j - 1)
      ) {
        v = Math.min(v, prev2[j - 2] + 1)
      }
      cur[j] = v
      if (v < rowMin) rowMin = v
    }
    if (rowMin > max) return max + 1
    const t = prev2
    prev2 = prev
    prev = cur
    cur = t
  }
  return prev[b.length]
}

function sharedStart(a: string, b: string): number {
  let i = 0
  while (i < a.length && i < b.length && a.charCodeAt(i) === b.charCodeAt(i)) i++
  return i
}

interface Best {
  distance: number
  verses: number
  word: string
  wordVerses: number
}

/**
 * Every word that occurs in the imported Bibles, with how many verses use it. Search uses it to offer
 * close spellings for words that aren't in the text at all, so correct words still match exactly.
 */
export function createVocabulary(
  counts: ReadonlyMap<string, number> | Readonly<Record<string, number>>,
): Vocabulary {
  const map: ReadonlyMap<string, number> =
    counts instanceof Map ? counts : new Map(Object.entries(counts))
  // UTF-16 code-unit sort matches binary search and Kotlin's String.compareTo.
  const terms = [...map.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

  function has(word: string, prefix: boolean): boolean {
    if (!prefix) return map.has(word)
    let lo = 0
    let hi = terms.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (terms[mid] < word) lo = mid + 1
      else hi = mid
    }
    return lo < terms.length && terms[lo].startsWith(word)
  }

  function similar(word: string, prefix: boolean, limit = 3): Alternative[] {
    if (word.length < 4 || /\d/.test(word)) return []
    const max = word.length <= 5 ? 1 : 2
    const found = new Map<string, Best>()
    const first = word.charCodeAt(0)
    for (const term of terms) {
      if (term.length === 0 || term.charCodeAt(0) !== first) continue
      // While typing, compare against the start of each word, allowing it to be a letter short or long.
      let candidates: string[]
      if (prefix) {
        const c1 = term.slice(0, word.length - 1)
        const c2 = term.slice(0, word.length)
        const c3 = term.slice(0, word.length + 1)
        candidates = [c1]
        if (c2 !== c1) candidates.push(c2)
        if (c3 !== c2 && c3 !== c1) candidates.push(c3)
      } else {
        candidates = [term]
      }
      let candidate = ''
      let d = max + 1
      for (const c of candidates) {
        if (Math.abs(c.length - word.length) > max) continue
        const cd = distance(word, c, max)
        if (cd < d) {
          d = cd
          candidate = c
        }
      }
      if (d > max) continue
      const n = map.get(term)!
      let b = found.get(candidate)
      if (!b) {
        b = { distance: d, verses: 0, word: term, wordVerses: 0 }
        found.set(candidate, b)
      }
      b.verses += n
      if (n > b.wordVerses) {
        b.word = term
        b.wordVerses = n
      }
    }
    const ranked = [...found.entries()].sort(([ak, av], [bk, bv]) => {
      if (av.distance !== bv.distance) return av.distance - bv.distance
      const ss = sharedStart(word, bk) - sharedStart(word, ak)
      if (ss !== 0) return ss
      return bv.verses - av.verses
    })
    // Only the nearest spellings count, and a two-edit guess is shaky enough to keep just the best one.
    if (ranked.length === 0) return []
    const best = ranked[0][1].distance
    const cap = best >= 2 ? 1 : limit
    return ranked
      .filter(([, v]) => v.distance === best)
      .slice(0, cap)
      .map(([k, v]) => ({ match: k, shown: v.word }))
  }

  return { has, similar }
}

const TOKEN = /[\p{L}\p{N}]+/gu
const POSSESSIVE = /['’]s\b/gi
const HYPHENATED = /[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+/gu
const QUOTED = /"([^"]+)"/g
const ANY_QUOTED = /"[^"]*"/g

/**
 * Turns what the user typed into an FTS MATCH expression. Quoted text stays a phrase; other words
 * must all appear, and the last word matches as a prefix while typing. `alternatives` can add other
 * spellings for a word, which match as well, grouped in parentheses. Parts are joined with an explicit
 * AND, which FTS5 needs before a parenthesised group.
 */
export function buildQuery(
  input: string,
  alternatives: (word: string, prefix: boolean) => Alternative[] = () => [],
  /** The whole input as one phrase of whole words: no other spellings, no prefix, quotes ignored. */
  exact = false,
): FtsQuery | null {
  if (exact) {
    const all = [...input.replace(POSSESSIVE, '').matchAll(TOKEN)].map((t) => fold(t[0]))
    return all.length ? { match: `"${all.join(' ')}"`, highlight: all, shown: [], typed: all } : null
  }
  // "God's" → god (not god + any word starting with s); "self-control" → the phrase "self control".
  const cleaned = input
    .replace(POSSESSIVE, '')
    .replace(HYPHENATED, (m) => `"${m.replace(/-/g, ' ')}"`)

  const phrases: string[][] = []
  for (const m of cleaned.matchAll(QUOTED)) {
    const tokens = [...m[1].matchAll(TOKEN)].map((t) => fold(t[0]))
    if (tokens.length > 0) phrases.push(tokens)
  }

  const rest = cleaned.replace(ANY_QUOTED, ' ')
  // FTS operators (AND, OR, NOT, NEAR) are case-sensitive; lowercase terms are always plain words.
  const words = [...rest.matchAll(TOKEN)].map((t) => fold(t[0]))

  const shown: string[] = []
  const highlight: string[] = [...phrases.flat(), ...words]
  const parts: string[] = phrases.map((p) => `"${p.join(' ')}"`)

  words.forEach((w, i) => {
    const prefix = i === words.length - 1
    const alts = alternatives(w, prefix)
    for (const a of alts) {
      shown.push(a.shown)
      highlight.push(a.match)
    }
    const all = [w, ...alts.map((a) => a.match)].map((t) => (prefix ? `${t}*` : t))
    parts.push(all.length === 1 ? all[0] : `(${all.join(' OR ')})`)
  })

  if (parts.length === 0) return null
  return {
    // Explicit AND: FTS5 (the web build's full-text engine) rejects an implicit AND before a parenthesised group.
    match: parts.join(' AND '),
    highlight,
    shown: [...new Set(shown)],
    typed: [...phrases.flat(), ...words],
  }
}

export function ftsQuery(input: string): string | null {
  return buildQuery(input)?.match ?? null
}
