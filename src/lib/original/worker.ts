/// <reference lib="webworker" />
// The Hebrew, Aramaic and Greek behind each verse, in its own SQLite database and worker so the Bible database never
// waits on it. It isn't part of the app download: the first time someone opens the original text it's fetched once
// (about 14 MB, gzipped), unpacked, and kept in the browser's private file system next to the app's own data.
// Built by the Android app's tools/original from STEPBible data and the BSB tables (see licenses/original.txt); no
// translation's text is in it.

import sqlite3InitModule, { type Database, type SqlValue } from '@sqlite.org/sqlite-wasm'
import {
  findLexiconCandidates,
  groupAndRankLexicon,
  indexLexicon,
  type IndexedLexiconRow,
  type LexiconHit,
} from './study'
import { findPhrase, shownWords, wordKey, type Phrase, type Together } from './phrase'

/** Bumped when the data changes: an older copy is replaced the next time it's opened. */
const VERSION = 1
const FILE = `/original-${VERSION}.db`

export interface Word { verse: number; n: number; text: string; translit: string; strong: string; morph: string; gloss: string }
export interface Entry { strong: string; lemma: string; translit: string; gloss: string; definition: string }
/** A verse a word or phrase is used in, how many times, and (for a phrase) its words as written there, by number. */
export interface Use { book: number; chapter: number; verse: number; times: number; line?: { n: number; text: string }[] }

let db: Database | null = null
type Sqlite3 = Awaited<ReturnType<typeof sqlite3InitModule>>
type Pool = Awaited<ReturnType<Sqlite3['installOpfsSAHPoolVfs']>>
let sqlite3: Sqlite3
let pool: Pool | null = null
let indexed = false
let lexiconIndex: IndexedLexiconRow[] | null = null
/** Each dictionary word's Strong's numbers, its senses together. */
let senses: Map<string, string[]> | null = null

const hasOpfs =
  typeof FileSystemFileHandle !== 'undefined' &&
  'createSyncAccessHandle' in FileSystemFileHandle.prototype

const started = (async () => {
  sqlite3 = await sqlite3InitModule()
  if (!hasOpfs) return
  // The pool can be locked for a moment by a worker that hasn't let go yet (a reload, a second tab): try again.
  for (let attempt = 0; !pool; attempt++) {
    try {
      pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'original' })
    } catch (e) {
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 300))
        continue
      }
      console.warn('OPFS unavailable for the original text', e)
      return
    }
  }
  // Earlier versions go; the current one opens if it's there and whole, and is fetched again if it isn't.
  for (const name of pool.getFileNames()) if (name !== FILE && !name.startsWith(FILE)) pool.unlink(name)
  if (pool.getFileNames().includes(FILE)) {
    try {
      db = usable(new pool.OpfsSAHPoolDb(FILE))
    } catch (e) {
      console.warn('The kept original text is damaged; it will be fetched again', e)
      pool.unlink(FILE)
    }
  }
})()

/** The database if it has the tables this worker reads; closed with an error if not. */
function usable(d: Database): Database {
  try {
    d.selectValue('SELECT strong FROM lexicon LIMIT 1')
    d.selectValue('SELECT book FROM words LIMIT 1')
    return d
  } catch (e) {
    d.close()
    throw e
  }
}

/** A whole SQLite file is exactly its page count times its page size, both written in its 100-byte header. */
function wholeSize(header: Uint8Array): number {
  const v = new DataView(header.buffer, header.byteOffset, header.byteLength)
  const pageSize = v.getUint16(16) === 1 ? 65536 : v.getUint16(16)
  return pageSize * v.getUint32(28)
}

function all(sql: string, bind: SqlValue[] = []) {
  return db!.selectObjects(sql, bind)
}

/** In chunks, well under SQLite's limit on values in one query. */
function inList(sql: string, keys: string[]) {
  const unique = [...new Set(keys)]
  const out: Record<string, SqlValue>[] = []
  for (let i = 0; i < unique.length; i += 500) {
    const chunk = unique.slice(i, i + 500)
    out.push(...all(`${sql} (${chunk.map(() => '?').join(',')})`, chunk))
  }
  return out
}

async function need() {
  await started
  if (!db) throw new Error('not installed')
}

function ensureWordsIndex() {
  if (indexed) return
  try {
    db!.exec('CREATE INDEX IF NOT EXISTS words_strong ON words (strong, book, chapter, verse)')
    indexed = true
  } catch (e) {
    console.warn('Couldn’t index the original words', e)
  }
}

const api = {
  /** Whether the data is here to use, and whether it's kept between visits (without a private file system, not). */
  async status() {
    await started
    return { installed: !!db, kept: !!pool }
  },

  /** Closes the database, removes it from the private file system, and clears cached state. */
  async remove() {
    await started
    if (db) {
      try {
        db.close()
      } catch {
        // Already closed.
      }
      db = null
    }
    if (pool) {
      try {
        pool.unlink(FILE)
      } catch {
        // Already gone.
      }
    }
    indexed = false
    lexiconIndex = null
    senses = null
    return true
  },

  /**
   * Fetches and keeps the data, reporting progress as messages of type 'progress' (0–1). It's unpacked as it arrives
   * and written straight to the private file system, so a 54 MB database never sits in memory whole; one that comes
   * in cut short is thrown away rather than kept.
   */
  async install(url: string) {
    await started
    if (db) return true
    const res = await fetch(url, { cache: 'no-cache' })
    if (!res.ok || !res.body) throw new Error(`Couldn’t download the original text (${res.status}).`)
    // A server that sends it with Content-Encoding has already unpacked it, and its length is the packed one.
    const total = res.headers.get('content-encoding') ? 0 : Number(res.headers.get('content-length') ?? 0)
    let got = 0
    const counted = res.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, c) {
          got += chunk.length
          if (total) postMessage({ type: 'progress', value: Math.min(1, got / total) })
          c.enqueue(chunk)
        },
      }),
    )
    // Peek at the start to see whether it's still packed.
    const raw = counted.getReader()
    const first = await raw.read()
    const replay = new ReadableStream<Uint8Array>({
      start(c) {
        if (!first.done) c.enqueue(first.value)
      },
      async pull(c) {
        const r = await raw.read()
        if (r.done) c.close()
        else c.enqueue(r.value)
      },
    })
    const packed = !first.done && first.value[0] === 0x1f && first.value[1] === 0x8b
    if (packed && typeof DecompressionStream === 'undefined') {
      throw new Error('This browser can’t unpack the original text. Updating iOS should fix it.')
    }
    const plain = (packed ? replay.pipeThrough(new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>) : replay).getReader()

    // The header, kept from the first 100 bytes, says how big the whole file should be.
    const header = new Uint8Array(100)
    let written = 0
    const nextChunk = async () => {
      const r = await plain.read()
      if (r.done) return undefined
      if (written < 100) header.set(r.value.subarray(0, 100 - written), written)
      written += r.value.length
      return r.value
    }
    const complete = () => {
      if (total && got !== total) return false
      return written >= 100 && wholeSize(header) === written
    }

    const cutShort = 'The download was cut short. Try again on a steadier connection.'
    if (pool) {
      try {
        await pool.importDb(FILE, nextChunk)
      } catch (e) {
        // A connection dropped mid-stream, or a page that isn't the data (a Wi-Fi sign-in page): nothing is kept.
        console.warn('Original text import failed', e)
        pool.unlink(FILE)
        throw new Error(cutShort)
      }
      if (!complete()) {
        pool.unlink(FILE)
        throw new Error(cutShort)
      }
      try {
        db = usable(new pool.OpfsSAHPoolDb(FILE))
      } catch {
        pool.unlink(FILE)
        throw new Error('The original text couldn’t be opened. Try again.')
      }
      return true
    }

    // No private file system (a private tab): in memory, for this visit only.
    const parts: Uint8Array[] = []
    try {
      for (let c = await nextChunk(); c; c = await nextChunk()) parts.push(c)
    } catch (e) {
      console.warn('Original text download failed', e)
      throw new Error(cutShort)
    }
    if (!complete()) throw new Error(cutShort)
    const bytes = join(parts, written)
    parts.length = 0
    const p = sqlite3.wasm.allocFromTypedArray(bytes)
    const memory = new sqlite3.oo1.DB()
    const { SQLITE_DESERIALIZE_FREEONCLOSE, SQLITE_DESERIALIZE_RESIZEABLE } = sqlite3.capi
    const rc = sqlite3.capi.sqlite3_deserialize(memory.pointer!, 'main', p, bytes.length, bytes.length, SQLITE_DESERIALIZE_FREEONCLOSE | SQLITE_DESERIALIZE_RESIZEABLE)
    if (rc) {
      memory.close()
      throw new Error('The original text couldn’t be opened.')
    }
    try {
      db = usable(memory)
    } catch {
      throw new Error('The original text couldn’t be opened.')
    }
    return true
  },

  async words(book: number, chapter: number, verses: number[]): Promise<Record<number, Word[]>> {
    await need()
    const out: Record<number, Word[]> = {}
    for (const v of verses) out[v] = []
    if (!verses.length) return out
    const rows = all(
      `SELECT verse, n, text, translit, strong, morph, gloss FROM words WHERE book = ? AND chapter = ? AND verse BETWEEN ? AND ? ORDER BY verse, n`,
      [book, chapter, Math.min(...verses), Math.max(...verses)],
    )
    for (const r of rows) {
      const v = Number(r.verse)
      out[v]?.push({
        verse: v, n: Number(r.n), text: String(r.text ?? ''), translit: String(r.translit ?? ''),
        strong: String(r.strong ?? ''), morph: String(r.morph ?? ''), gloss: String(r.gloss ?? ''),
      })
    }
    return out
  },

  async lexicon(strongs: string[]): Promise<Record<string, Entry>> {
    await need()
    const out: Record<string, Entry> = {}
    for (const r of inList('SELECT strong, lemma, translit, gloss, definition FROM lexicon WHERE strong IN', strongs)) {
      out[String(r.strong)] = {
        strong: String(r.strong), lemma: String(r.lemma ?? ''), translit: String(r.translit ?? ''),
        gloss: String(r.gloss ?? ''), definition: String(r.definition ?? ''),
      }
    }
    return out
  },

  async morph(codes: string[]): Promise<Record<string, string>> {
    await need()
    const out: Record<string, string> = {}
    for (const r of inList('SELECT code, description FROM morph WHERE code IN', codes)) out[String(r.code)] = String(r.description ?? '')
    return out
  },

  /** The ESV's tags for a verse: its words, counted from 1, and the Strong's numbers each translates. */
  async esv(book: number, chapter: number, verse: number): Promise<Record<number, string[]>> {
    await need()
    const out: Record<number, string[]> = {}
    for (const r of all('SELECT word, strong FROM esv WHERE book = ? AND chapter = ? AND verse = ?', [book, chapter, verse])) {
      out[Number(r.word)] = String(r.strong ?? '').split(' ').filter(Boolean)
    }
    return out
  },

  /** How the BSB translates each word, most often first. */
  async renderings(strongs: string[]): Promise<Record<string, [string, number][]>> {
    await need()
    const out: Record<string, [string, number][]> = {}
    for (const r of inList('SELECT strong, english, count FROM renderings WHERE strong IN', strongs)) {
      ;(out[String(r.strong)] ??= []).push([String(r.english), Number(r.count)])
    }
    for (const k in out) out[k].sort((a, b) => b[1] - a[1])
    return out
  },

  /**
   * Looks up Hebrew/Greek words in the lexicon by Strong's code, original script or transliteration.
   * Returns empty without downloading if the database isn't installed.
   */
  async searchLexicon(query: string): Promise<LexiconHit[]> {
    await started
    if (!db) return []
    if (!lexiconIndex) {
      lexiconIndex = indexLexicon(
        all('SELECT strong, lemma, translit, gloss FROM lexicon').map((r) => ({
          strong: String(r.strong ?? ''),
          lemma: String(r.lemma ?? ''),
          translit: String(r.translit ?? ''),
          gloss: String(r.gloss ?? ''),
        })),
      )
    }
    const candidates = findLexiconCandidates(query, lexiconIndex)
    if (!candidates.length) return []
    ensureWordsIndex()
    const counts: Record<string, number> = {}
    // Chunked grouped counts for the candidate Strong's keys only.
    const unique = [...new Set(candidates.map((c) => c.row.strong))]
    for (let i = 0; i < unique.length; i += 500) {
      const chunk = unique.slice(i, i + 500)
      for (const r of all(`SELECT strong, COUNT(*) AS uses FROM words WHERE strong IN (${chunk.map(() => '?').join(',')}) GROUP BY strong`, chunk)) {
        counts[String(r.strong)] = Number(r.uses)
      }
    }
    return groupAndRankLexicon(candidates, counts, 3)
  },

  /**
   * Every verse a word (or merged senses of a word) is used in, in Bible order. The index this needs is built the
   * first time (a few seconds) rather than downloaded; without it the search still works, only slower.
   */
  async uses(strong: string | string[]): Promise<Use[]> {
    await need()
    ensureWordsIndex()
    const keys = [...new Set(Array.isArray(strong) ? strong : [strong])].filter(Boolean)
    if (!keys.length) return []
    const placeholders = keys.map(() => '?').join(',')
    return all(
      `SELECT book, chapter, verse, COUNT(*) AS times FROM words WHERE strong IN (${placeholders}) GROUP BY book, chapter, verse ORDER BY book, chapter, verse`,
      keys,
    ).map((r) => ({ book: Number(r.book), chapter: Number(r.chapter), verse: Number(r.verse), times: Number(r.times) }))
  },

  /**
   * Every verse with a phrase's words, in Bible order, for each way of asking how close they have to be, and the
   * Strong's numbers each of its words goes by.
   */
  async phrase(p: Phrase): Promise<{ uses: Record<Together, Use[]>; strongs: string[][] }> {
    await need()
    ensureWordsIndex()
    if (!senses) {
      senses = new Map()
      for (const r of all('SELECT strong FROM lexicon ORDER BY strong')) {
        const strong = String(r.strong)
        const key = wordKey(strong)
        const had = senses.get(key)
        if (had) had.push(strong)
        else senses.set(key, [strong])
      }
    }
    const numbers = (key: string) => {
      const k = key.replace('*', '')
      return senses!.get(k) ?? [k]
    }
    const strongs = p.keys.map(numbers)
    // The verses with every word, from the index alone; only those are read and looked at.
    const wanted = new Map<string, number>()
    for (const k of p.keys) wanted.set(k, (wanted.get(k) ?? 0) + 1)
    let verses: Set<number> | null = null
    for (const [k, times] of wanted) {
      const keys = numbers(k)
      const has = new Set<number>()
      const rows = db!.selectArrays(
        `SELECT book, chapter, verse FROM words WHERE strong IN (${keys.map(() => '?').join(',')}) GROUP BY book, chapter, verse HAVING COUNT(*) >= ${times}`,
        keys,
      )
      for (const [b, c, v] of rows) {
        const at = Number(b) * 1_000_000 + Number(c) * 1000 + Number(v)
        if (!verses || verses.has(at)) has.add(at)
      }
      verses = has
    }
    const uses: Record<Together, Use[]> = { order: [], near: [], verse: [] }
    const read = db!.prepare('SELECT n, text, strong, morph FROM words WHERE book = ? AND chapter = ? AND verse = ? ORDER BY n')
    try {
      for (const at of [...verses!].sort((a, b) => a - b)) {
        const [book, chapter, verse] = [Math.floor(at / 1_000_000), Math.floor(at / 1000) % 1000, at % 1000]
        read.bind([book, chapter, verse])
        const words: Pick<Word, 'n' | 'text' | 'strong' | 'morph'>[] = []
        while (read.step()) {
          const [n, text, strong, morph] = read.get([])
          words.push({ n: Number(n), text: String(text ?? ''), strong: String(strong ?? ''), morph: String(morph ?? '') })
        }
        read.reset()
        const found = findPhrase(words, p)
        for (const how of ['order', 'near', 'verse'] as const) {
          const hits = found[how]
          if (hits.length) uses[how].push({ book, chapter, verse, times: hits.length, line: shownWords(hits[0]).map((i) => ({ n: words[i].n, text: words[i].text })) })
        }
      }
    } finally {
      read.finalize()
    }
    return { uses, strongs }
  },
}

function join(parts: Uint8Array[], length: number) {
  const out = new Uint8Array(length)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export type Api = typeof api

addEventListener('message', async (e: MessageEvent) => {
  const { id, method, args } = e.data
  try {
    const result = await (api as Record<string, (...a: unknown[]) => unknown>)[method](...args)
    postMessage({ id, result })
  } catch (err) {
    postMessage({ id, error: err instanceof Error ? err.message : String(err) })
  }
})
