// Pure helpers for original-language lookup, Every-use rendering filters, and copying a word card to a note.
// Kept free of worker/DOM dependencies so they can be shared between worker, UI and unit tests.

import { plainGloss, stem, stopWords } from './match'
import type { Entry, Word } from './worker'

export interface LexiconRow {
  strong: string
  lemma: string
  translit: string
  gloss: string
}

export interface IndexedLexiconRow extends LexiconRow {
  base: string
  foldedLemma: string
  foldedTranslit: string
}

export interface LexiconHit {
  strongs: string[]
  lemma: string
  /** Transliteration with syllable dots removed. */
  translit: string
  gloss: string
  uses: number
  exact: boolean
}

export interface ParsedStrong {
  /** Letter + 4 digits, e.g. G0026 or H2617. */
  base: string
  /** Upper-case sense letter when given, else empty string. */
  sense: string
  /** base + sense, e.g. H2617A or G0026. */
  full: string
}

const STRONG_RE = /^([GgHh])0*(\d{1,4})([A-Za-z])?$/
const BASE_STRONG_RE = /^([GgHh]\d{4})/
const ORIGINAL_SCRIPT_RE = /[\u0370-\u03FF\u1F00-\u1FFF\u0590-\u05FF]/

/** Words never highlighted or required as content stems in rendering filters. */
export const markedNever = new Set(['not', 'must', 'no', 'nor', 'all', 'one', 'out', 'up', 'who', 'what'])

/**
 * Normalises Hebrew, Greek and transliterations for forgiving lookup: strips accents/vowel points, lower-cases,
 * turns Greek final ς into σ, drops non-letters (dots, hyphens, apostrophes, spaces), and folds ch/kh→h, ph→f.
 */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(/[^\p{L}]+|\p{Lm}+/gu, '')
    .replace(/ch|kh/g, 'h')
    .replace(/ph/g, 'f')
}

/** Parses a Strong's reference such as "G26", "h02617", or "H2617a". */
export function parseStrong(query: string): ParsedStrong | null {
  const m = STRONG_RE.exec(query.trim())
  if (!m) return null
  const base = `${m[1].toUpperCase()}${m[2].padStart(4, '0')}`
  const sense = (m[3] ?? '').toUpperCase()
  return { base, sense, full: `${base}${sense}` }
}

/** Letter + 4 digits of a Strong's key ("H2617A" → "H2617"). */
export function baseStrong(strong: string): string {
  const m = BASE_STRONG_RE.exec(strong)
  return m ? m[1].toUpperCase() : strong.toUpperCase()
}

export function hasOriginalScript(query: string): boolean {
  return ORIGINAL_SCRIPT_RE.test(query)
}

/** Cheap pre-check so ordinary short or multi-word English searches don't need to talk to the original worker. */
export function couldLookupOriginal(query: string): boolean {
  const q = query.trim()
  if (!q) return false
  if (parseStrong(q)) return true
  if (hasOriginalScript(q)) return fold(q).length > 0
  if (/\d/.test(q)) return false
  if (q.split(/\s+/).length > 2) return false
  return fold(q).length >= 4
}

/** Prepares the lexicon rows once in memory for fast repeated lookups. */
export function indexLexicon(rows: LexiconRow[]): IndexedLexiconRow[] {
  return [...rows]
    .sort((a, b) => (a.strong < b.strong ? -1 : a.strong > b.strong ? 1 : 0))
    .map((r) => ({
      ...r,
      base: baseStrong(r.strong),
      foldedLemma: fold(r.lemma),
      foldedTranslit: fold(r.translit),
    }))
}

/** Finds lexicon entries matching a Strong's code, Greek/Hebrew script, or transliteration query. */
export function findLexiconCandidates(
  query: string,
  rows: readonly IndexedLexiconRow[],
): { row: IndexedLexiconRow; exact: boolean }[] {
  const q = query.trim()
  if (!q) return []

  const parsed = parseStrong(q)
  if (parsed) {
    const out: { row: IndexedLexiconRow; exact: boolean }[] = []
    for (const row of rows) {
      const hit = parsed.sense ? row.strong.toUpperCase() === parsed.full : row.base === parsed.base
      if (hit) out.push({ row, exact: true })
    }
    return out
  }

  if (hasOriginalScript(q)) {
    const fq = fold(q)
    if (!fq) return []
    const out: { row: IndexedLexiconRow; exact: boolean }[] = []
    for (const row of rows) {
      if (!row.foldedLemma) continue
      if (row.foldedLemma === fq) out.push({ row, exact: true })
      else if (fq.length >= 2 && row.foldedLemma.startsWith(fq)) out.push({ row, exact: false })
    }
    return out
  }

  if (/\d/.test(q) || q.split(/\s+/).length > 2) return []
  const fq = fold(q)
  if (fq.length < 4) return []
  const out: { row: IndexedLexiconRow; exact: boolean }[] = []
  for (const row of rows) {
    if (!row.foldedTranslit) continue
    if (row.foldedTranslit === fq) out.push({ row, exact: true })
    else if (fq.length >= 5 && row.foldedTranslit.startsWith(fq)) out.push({ row, exact: false })
  }
  return out
}

/** Gloss shown for a word or group of senses: for several senses, anything after a colon is dropped ("soul: life" → "soul"). */
export function groupGloss(glosses: readonly string[]): string {
  const first = glosses[0]?.trim() ?? ''
  if (glosses.length <= 1) return first
  return first.replace(/:.*$/, '').trim() || first
}

/**
 * Merges senses sharing a base number and folded lemma into one row, drops rows with zero uses,
 * and orders exact matches before prefix matches, then most uses first.
 */
export function groupAndRankLexicon(
  candidates: readonly { row: IndexedLexiconRow; exact: boolean }[],
  counts: Readonly<Record<string, number>>,
  limit = 3,
): LexiconHit[] {
  const groups = new Map<string, { rows: IndexedLexiconRow[]; exact: boolean; uses: number }>()
  for (const { row, exact } of candidates) {
    const key = `${row.base}\0${row.foldedLemma}`
    let g = groups.get(key)
    if (!g) {
      g = { rows: [], exact: false, uses: 0 }
      groups.set(key, g)
    }
    if (!g.rows.some((r) => r.strong === row.strong)) {
      g.rows.push(row)
      g.uses += counts[row.strong] ?? 0
    }
    if (exact) g.exact = true
  }

  const hits: LexiconHit[] = []
  for (const g of groups.values()) {
    if (g.uses <= 0) continue
    g.rows.sort((a, b) => (a.strong < b.strong ? -1 : a.strong > b.strong ? 1 : 0))
    const first = g.rows[0]
    hits.push({
      strongs: g.rows.map((r) => r.strong),
      lemma: first.lemma,
      translit: first.translit.replace(/\./g, ''),
      gloss: groupGloss(g.rows.map((r) => r.gloss)),
      uses: g.uses,
      exact: g.exact,
    })
  }

  hits.sort((a, b) => {
    if (a.exact !== b.exact) return a.exact ? -1 : 1
    if (b.uses !== a.uses) return b.uses - a.uses
    return a.strongs[0] < b.strongs[0] ? -1 : a.strongs[0] > b.strongs[0] ? 1 : 0
  })

  return hits.slice(0, limit)
}

/** Combines BSB rendering counts across all senses of a word, most common first. */
export function mergeRenderings(
  byStrong: Readonly<Record<string, [string, number][]>>,
  strongs: readonly string[],
): [string, number][] {
  const totals = new Map<string, number>()
  for (const s of strongs) {
    for (const [english, count] of byStrong[s] ?? []) {
      totals.set(english, (totals.get(english) ?? 0) + count)
    }
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
}

/**
 * The BSB renderings offered in the "Translated" filter: up to 8 renderings each ≥ 2% of total,
 * only when at least 2 qualify and the word is in ≤ 1500 verses.
 */
export function filterableRenderings(
  renderings: readonly [string, number][],
  verseCount: number,
): [string, number][] {
  if (verseCount > 1500) return []
  const total = renderings.reduce((a, [, c]) => a + c, 0)
  if (total <= 0) return []
  // Renderings that come to the same words ("wind" and "winds") would filter alike: one choice, the commoner name.
  const merged = new Map<string, [string, number]>()
  for (const [english, count] of renderings) {
    const key = renderingStems(english).sort().join(' ')
    const had = merged.get(key)
    if (had) had[1] += count
    else merged.set(key, [english, count])
  }
  const qualifying = [...merged.values()].sort((a, b) => b[1] - a[1]).filter(([, c]) => c * 50 >= total)
  if (qualifying.length < 2) return []
  return qualifying.slice(0, 8)
}

/** Content stems required for a BSB rendering (dropping stop words and markedNever unless nothing else remains). */
export function renderingStems(rendering: string): string[] {
  const raw = [...rendering.matchAll(/\p{L}+/gu)].map((m) => m[0].toLowerCase())
  const kept = raw.filter((w) => !stopWords.has(w) && !markedNever.has(w))
  const source = kept.length ? kept : raw
  return [...new Set(source.map(stem))]
}

function textStems(text: string): Set<string> {
  return new Set([...text.matchAll(/\p{L}+/gu)].map((m) => stem(m[0])))
}

/**
 * Whether a verse matches the chosen rendering filter.
 * For ESV, every content stem must appear in the words tagged with this Strong's number;
 * for any other translation, anywhere in the verse text.
 */
export function matchesRendering(
  text: string | null,
  marks: readonly [number, number][] | undefined,
  isEsv: boolean,
  rendering: string,
): boolean {
  if (text == null) return false
  const need = renderingStems(rendering)
  if (!need.length) return false
  if (isEsv) {
    if (!marks?.length) return false
    const have = new Set<string>()
    for (const [a, b] of marks) {
      for (const m of text.slice(a, b).matchAll(/\p{L}+/gu)) have.add(stem(m[0]))
    }
    return need.every((s) => have.has(s))
  }
  const have = textStems(text)
  return need.every((s) => have.has(s))
}

/** Formats a word card entry for Copy and Add to note (translits without syllable dots). */
export function formatWordNote(
  word: Pick<Word, 'text' | 'translit' | 'gloss'>,
  entry?: Pick<Entry, 'lemma' | 'gloss'> | null,
): string {
  const tl = word.translit.replace(/\./g, '').trim()
  const gloss = plainGloss(word.gloss)
  const lead = tl ? `${word.text} (${tl})` : word.text
  const lemma = entry?.lemma?.trim() ?? ''
  const lexGloss = entry?.gloss?.trim() ?? ''

  let tail = ''
  if (lemma && lemma !== word.text) {
    tail = lexGloss ? `from ${lemma}, ${lexGloss}` : `from ${lemma}`
  } else if (lexGloss && lexGloss.toLowerCase() !== gloss.toLowerCase()) {
    tail = lexGloss
  }

  if (gloss && tail) return `${lead} — ${gloss}; ${tail}`
  if (gloss) return `${lead} — ${gloss}`
  if (tail) return `${lead} — ${tail}`
  return lead
}

/** Initial editor content when seeding a new note (trailing space) or appending to an existing note (new line). */
export function seedNoteText(existing: string, seed: string): string {
  if (!existing.trim()) return `${seed} `
  return `${existing.trimEnd()}\n${seed} `
}

/** How a search row names its Strong's number: "H7307" for H7307G, "G26" for G0026. Rows share one base. */
export function strongLabel(strongs: string[]): string {
  const m = /^([GH])0*(\d+)/.exec(strongs[0] ?? '')
  return m ? m[1] + m[2] : ''
}
