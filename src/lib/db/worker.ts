/// <reference lib="webworker" />
// The database runs here, off the main thread: SQLite compiled to WebAssembly, stored in the browser's private file
// system (OPFS) through the "SAH pool" VFS, which needs no special server headers. The main thread calls the methods
// of `api` by name (see client.ts) and hears which tables changed, so open screens can refresh.

import sqlite3InitModule, { type Database, type SqlValue } from '@sqlite.org/sqlite-wasm'
import { MIGRATIONS, SCHEMA, SCHEMA_VERSION } from './schema'
import { findNoteLinks as findReferences } from '../data/noteLinks'
import type { Article, Heading, Passage, PassageWithTags, StudyNote, Tag, Verse, VerseMark } from '../types'

/** Topic colours offered when creating a tag; also used for topics made from the index. ARGB, as Android. */
export const TAG_COLORS = [
  0xff6750a4, 0xffb3261e, 0xff00897b, 0xff1e88e5, 0xfff57c00, 0xff43a047, 0xff6d4c41, 0xff546e7a,
].map((c) => c | 0)

let db: Database
/** False when OPFS isn't available (a private window, an old browser): data then lasts only for the session. */
let persistent = true
/**
 * Why storage isn't durable. Busy: the browser has the private file system, but another copy of the app (a second
 * tab, or the old page still letting go after an update) holds the database. Unavailable: no private file system.
 */
let problem: 'busy' | 'unavailable' | null = null
/** When each start-up step finished, in epoch ms (see launch.ts); tries is how many goes storage took. */
const now = () => performance.timeOrigin + performance.now()
const timing: Record<string, number> = { worker: now() }

/** The file is held by another copy of the app: Chromium says NoModificationAllowed, WebKit InvalidState. */
function locked(e: unknown) {
  const err = e as { name?: string; message?: string } | null
  return /NoModificationAllowed|InvalidState/.test(err?.name ?? '') || /access handle/i.test(err?.message ?? '')
}

async function open() {
  const sqlite3 = await sqlite3InitModule()
  timing.sqlite = now()
  const hasOpfs = typeof navigator.storage?.getDirectory === 'function' && 'FileSystemSyncAccessHandle' in self
  // The pool's files can be locked for a few seconds by a page that hasn't let go (a reload after an update, a second
  // copy of the app), so keep trying, a little longer each time, before giving up on durable storage.
  let lastError: unknown = null
  let attempts = 8
  for (let attempt = 0; hasOpfs && attempt < attempts; attempt++) {
    try {
      const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'bible' })
      db = new pool.OpfsSAHPoolDb('/bible.sqlite3')
      timing.tries = attempt + 1
      break
    } catch (e) {
      lastError = e
      // Anything but a lock is tried once or twice more (it may be passing), not for seconds.
      if (!locked(e)) attempts = Math.min(attempts, 2)
      await new Promise((r) => setTimeout(r, Math.min(250 * (attempt + 1), 1000)))
    }
  }
  timing.storage = now()
  if (!db) {
    console.warn('OPFS unavailable, using memory', lastError)
    persistent = false
    problem = hasOpfs && locked(lastError) ? 'busy' : 'unavailable'
    db = new sqlite3.oo1.DB(':memory:')
  }
  // Every commit is written through before it returns (rollback journal, full sync): a note saved is on disk, even
  // if iOS ends the app a moment later.
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = TRUNCATE; PRAGMA synchronous = FULL;')
  const version = Number(one<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0)
  // SCHEMA is always the newest shape and creates what's missing; a file from an older version is brought up to date
  // step by step, all or nothing. A file from a newer version of the app is left as it is.
  db.exec(SCHEMA)
  if (version >= 1 && version < SCHEMA_VERSION) {
    tx(() => {
      for (let v = version + 1; v <= SCHEMA_VERSION; v++) if (MIGRATIONS[v]) db.exec(MIGRATIONS[v])
    })
  }
  if (version < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  timing.ready = now()
}

const ready = open()

// --- helpers ---

type Row = Record<string, SqlValue>

function all<T = Row>(sql: string, bind: SqlValue[] = []): T[] {
  return db.selectObjects(sql, bind) as T[]
}

function one<T = Row>(sql: string, bind: SqlValue[] = []): T | undefined {
  return all<T>(sql, bind)[0]
}

function run(sql: string, bind: SqlValue[] = []): number {
  db.exec({ sql, bind })
  return Number(db.selectValue('SELECT last_insert_rowid()'))
}

function tx<T>(fn: () => T): T {
  db.exec('BEGIN')
  try {
    const r = fn()
    db.exec('COMMIT')
    return r
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

/** Tells the main thread which tables changed, so live queries over them re-run. */
function changed(...tables: string[]) {
  postMessage({ type: 'changed', tables })
}

const bool = (v: SqlValue) => v === 1 || (v as unknown) === true

function verse(r: Row): Verse {
  return {
    id: Number(r.id), translationId: Number(r.translationId), book: Number(r.book), chapter: Number(r.chapter),
    verse: Number(r.verse), text: String(r.text), paragraph: bool(r.paragraph), poetry: bool(r.poetry),
  }
}

/** Passages with their topics, in the order the rows came. */
function withTags(passages: Passage[]): PassageWithTags[] {
  if (passages.length === 0) return []
  const ids = passages.map((p) => p.id)
  const links = all<{ passageId: number } & Tag>(
    `SELECT passage_tags.passageId, tags.* FROM passage_tags JOIN tags ON tags.id = passage_tags.tagId
     WHERE passage_tags.passageId IN (${ids.map(() => '?').join(',')}) ORDER BY tags.name COLLATE NOCASE`,
    ids,
  )
  const byPassage = new Map<number, Tag[]>()
  for (const { passageId, ...tag } of links) {
    const list = byPassage.get(passageId) ?? []
    list.push(tag as Tag)
    byPassage.set(passageId, list)
  }
  return passages.map((passage) => ({ passage, tags: byPassage.get(passage.id) ?? [] }))
}

function indexNote(passageId: number, note: string) {
  run('DELETE FROM note_refs WHERE passageId = ?', [passageId])
  for (const r of findReferences(note)) {
    run('INSERT INTO note_refs (passageId, book, start, "end") VALUES (?, ?, ?, ?)', [
      passageId, r.book, r.chapter * 1000 + (r.verseStart || 1), r.chapter * 1000 + (r.verseEnd || 999),
    ])
  }
}

function deleteEmptyPassages() {
  run(`DELETE FROM passages WHERE trim(note) = '' AND id NOT IN (SELECT passageId FROM passage_tags)`)
}

function savePassageRow(p: Omit<Passage, 'id'> & { id?: number }, tagIds: number[]): number {
  const now = Date.now()
  let id = p.id ?? 0
  if (id === 0) {
    id = run(
      'INSERT INTO passages (book, chapter, verseStart, verseEnd, note, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [p.book, p.chapter, p.verseStart, p.verseEnd, p.note, p.createdAt || now, now],
    )
  } else {
    run('UPDATE passages SET book = ?, chapter = ?, verseStart = ?, verseEnd = ?, note = ?, updatedAt = ? WHERE id = ?', [
      p.book, p.chapter, p.verseStart, p.verseEnd, p.note, now, id,
    ])
  }
  run('DELETE FROM passage_tags WHERE passageId = ?', [id])
  for (const t of tagIds) run('INSERT OR IGNORE INTO passage_tags (passageId, tagId) VALUES (?, ?)', [id, t])
  if (tagIds.length) run(`UPDATE tags SET lastUsedAt = ? WHERE id IN (${tagIds.map(() => '?').join(',')})`, [now, ...tagIds])
  indexNote(id, p.note)
  return id
}

function createTagRow(name: string, color: number): Tag {
  const clean = name.trim()
  const existing = one<Tag>('SELECT * FROM tags WHERE name = ? LIMIT 1', [clean])
  if (existing) return existing
  const now = Date.now()
  const id = run('INSERT INTO tags (name, color, description, createdAt, lastUsedAt) VALUES (?, ?, ?, ?, ?)', [clean, color, '', now, now])
  return { id, name: clean, color, description: '', createdAt: now, lastUsedAt: now }
}

const STUDY = ['passages', 'passage_tags', 'tags', 'note_refs']

// --- the API the main thread calls ---

export const api = {
  async status() {
    await ready
    return { persistent, problem, timing }
  },

  /** SQLite's own check of the database file: true when it's sound. Run once in a while, off the startup path. */
  async healthy() {
    await ready
    return all<{ quick_check: string }>('PRAGMA quick_check(1)')[0]?.quick_check === 'ok'
  },

  /** Raw read-only query, for anything not worth its own method. */
  async query(sql: string, bind: SqlValue[] = []) {
    await ready
    return all(sql, bind)
  },

  // Translations and text

  async translations() {
    await ready
    return all('SELECT * FROM translations ORDER BY abbreviation')
  },
  async renameTranslation(id: number, name: string) {
    await ready
    run('UPDATE translations SET name = ? WHERE id = ?', [name, id])
    changed('translations')
  },
  async deleteTranslation(id: number) {
    await ready
    tx(() => {
      for (const t of ['verses', 'headings', 'study_notes', 'articles', 'verse_marks', 'map_images']) {
        run(`DELETE FROM ${t} WHERE translationId = ?`, [id])
      }
      run('DELETE FROM translations WHERE id = ?', [id])
    })
    run(`INSERT INTO verses_fts(verses_fts) VALUES('rebuild')`)
    changed('translations', 'verses', 'study_notes', 'verse_marks', 'articles')
  },
  async chapters(t: number) {
    await ready
    return all<{ book: number; chapter: number }>('SELECT DISTINCT book, chapter FROM verses WHERE translationId = ? ORDER BY book, chapter', [t])
  },
  async verseNumbers(t: number, book: number, chapter: number) {
    await ready
    return all<{ verse: number }>('SELECT verse FROM verses WHERE translationId = ? AND book = ? AND chapter = ? ORDER BY verse', [t, book, chapter]).map((r) => r.verse)
  },
  async chapter(t: number, book: number, chapter: number) {
    await ready
    return all('SELECT * FROM verses WHERE translationId = ? AND book = ? AND chapter = ? ORDER BY verse', [t, book, chapter]).map(verse)
  },
  async range(t: number, book: number, chapter: number, start: number, end: number) {
    await ready
    return all('SELECT * FROM verses WHERE translationId = ? AND book = ? AND chapter = ? AND verse BETWEEN ? AND ? ORDER BY verse', [
      t, book, chapter, start, end,
    ]).map(verse)
  },
  async headings(t: number, book: number, chapter: number) {
    await ready
    return all<Heading>('SELECT * FROM headings WHERE translationId = ? AND book = ? AND chapter = ? ORDER BY beforeVerse, "offset", id', [t, book, chapter])
  },

  /**
   * Matches every translation (or only `only`, when given), then shows each matching verse in translation `t`. The full-text match runs once, as
   * a subquery: joining on it lets SQLite re-evaluate MATCH per row, which is very slow.
   */
  async search(t: number, match: string, fromBook: number, toBook: number, limit: number, only: number | null = null) {
    await ready
    return all(
      `SELECT v.*, h.inCurrent AS inCurrent, h.otherId AS otherId FROM (
         SELECT book, chapter, verse, MAX(translationId = ?) AS inCurrent,
                MIN(CASE WHEN translationId != ? THEN translationId END) AS otherId
         FROM verses
         WHERE id IN (SELECT rowid FROM verses_fts WHERE verses_fts MATCH ?)
           AND book BETWEEN ? AND ?
           AND (? IS NULL OR translationId = ?)
         GROUP BY book, chapter, verse
       ) AS h
       JOIN verses AS v ON v.translationId = ? AND v.book = h.book AND v.chapter = h.chapter AND v.verse = h.verse
       ORDER BY v.book, v.chapter, v.verse LIMIT ?`,
      [t, t, match, fromBook, toBook, only, only, t, limit],
    ).map((r) => ({ verse: verse(r), inCurrent: bool(r.inCurrent), otherId: r.otherId == null ? null : Number(r.otherId) }))
  },
  /** Every word in the index with how many verses hold it, for spelling suggestions. */
  async vocabulary() {
    await ready
    db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS verses_vocab USING fts5vocab(verses_fts, 'row')`)
    return all<{ term: string; doc: number }>('SELECT term, doc FROM verses_vocab')
  },

  // Study Bible data

  async notesAt(book: number, from: number, to: number) {
    await ready
    // The most specific first, then the wider sections around them.
    return all<StudyNote>('SELECT * FROM study_notes WHERE book = ? AND start <= ? AND "end" >= ? ORDER BY ("end" - start), id', [book, to, from])
  },
  async marks(book: number, from: number, to: number) {
    await ready
    return all<VerseMark>('SELECT * FROM verse_marks WHERE book = ? AND pos BETWEEN ? AND ? ORDER BY translationId, pos, id', [book, from, to])
  },
  async footnotes(t: number, book: number, chapter: number) {
    await ready
    return all<VerseMark>('SELECT * FROM verse_marks WHERE translationId = ? AND book = ? AND pos BETWEEN ? AND ? AND kind = 1', [
      t, book, chapter * 1000, chapter * 1000 + 999,
    ])
  },
  async article(anchor: string) {
    await ready
    return one<Article>('SELECT * FROM articles WHERE anchor = ? LIMIT 1', [anchor]) ?? null
  },
  async articles(prefix: string) {
    await ready
    return all<Article>(`SELECT * FROM articles WHERE anchor LIKE ? || '%' ORDER BY id`, [prefix])
  },
  /** Articles of one kind, by anchor prefix (`map`, `conc`, `bk`, `art`, `sbcht`), without their bodies. */
  async articleTitles(prefix: string) {
    await ready
    return all<Article>(`SELECT id, translationId, anchor, title, '' AS html FROM articles WHERE anchor LIKE ? || '%' ORDER BY id`, [prefix])
  },
  /**
   * The study Bible's contents: introductions, theme essays and charts, each with only the start of its body (enough
   * for the author's byline, and to tell a chart drawn as a picture).
   */
  async contents() {
    await ready
    return all<Article>(
      `SELECT id, translationId, anchor, title, substr(html, 1, 120) AS html FROM articles
       WHERE anchor GLOB 'bk[0-9]*' OR anchor GLOB 'art[0-9]*' OR anchor LIKE 'sbcht%'
          OR anchor IN ('otintro', 'pentintro', 'histintro', 'wisintro', 'prophintro', 'timeintro', 'ntintro', 'gospintro', 'lettintro', 'harmony', 'weights')
       ORDER BY id`,
    )
  },
  async mapImage(anchor: string) {
    await ready
    const r = one<{ type: string; data: Uint8Array }>('SELECT type, data FROM map_images WHERE anchor = ? LIMIT 1', [anchor])
    return r ? { type: r.type, data: r.data } : null
  },
  /**
   * The subject itself first ("Grace"), then essays with it as a word in their title ("Love and Grace"), then titles
   * starting with it ("Gracious"), then titles with it as a word, then mentions, and last titles with it only inside
   * a word ("Disgrace"). Index entries match only by subject: their bodies are verse quotes, which Bible search covers.
   */
  async searchStudy(q: string) {
    await ready
    const articles = all<Article>(
      `SELECT * FROM articles WHERE (title LIKE '%' || ?1 || '%' OR (anchor NOT LIKE 'conc%' AND html LIKE '%' || ?1 || '%'))
         AND anchor NOT LIKE 'map%'
       ORDER BY CASE WHEN title LIKE ?1 OR title LIKE ?1 || '*%' OR title LIKE ?1 || ' (%' THEN 0
         WHEN anchor LIKE 'art%' AND (' ' || title || ' ') LIKE '% ' || ?1 || ' %' THEN 1
         WHEN title LIKE ?1 || '%' THEN 2
         WHEN (' ' || replace(title, '(', ' ')) LIKE '% ' || ?1 || '%' THEN 3
         WHEN title LIKE '%' || ?1 || '%' THEN 5 ELSE 4 END, (anchor LIKE 'conc%') DESC, id LIMIT 50`,
      [q],
    )
    const notes = all<StudyNote>(`SELECT * FROM study_notes WHERE html LIKE '%' || ? || '%' ORDER BY book, start LIMIT 200`, [q])
    return { notes, articles }
  },
  /** Which translations carry study notes, and which carry cross-references or footnotes. */
  async studyTranslations() {
    await ready
    return {
      annotated: all<{ t: number }>('SELECT DISTINCT translationId AS t FROM study_notes').map((r) => r.t),
      marked: all<{ t: number }>('SELECT DISTINCT translationId AS t FROM verse_marks').map((r) => r.t),
    }
  },

  // Import: the main thread parses the file, then streams its rows here in batches.

  async beginImport(abbreviation: string, name: string) {
    await ready
    return run('INSERT INTO translations (abbreviation, name, importedAt) VALUES (?, ?, ?)', [abbreviation, name, Date.now()])
  },
  async insertRows(table: 'verses' | 'headings' | 'study_notes' | 'verse_marks' | 'articles', t: number, rows: Row[]) {
    await ready
    const cols: Record<string, string[]> = {
      verses: ['book', 'chapter', 'verse', 'text', 'paragraph', 'poetry'],
      headings: ['book', 'chapter', 'beforeVerse', 'text', 'offset'],
      study_notes: ['book', 'start', 'end', 'title', 'html'],
      verse_marks: ['book', 'pos', 'kind', 'label', 'offset', 'phrase', 'html'],
      articles: ['anchor', 'title', 'html'],
    }
    const c = cols[table]
    const stmt = db.prepare(`INSERT INTO ${table} (translationId, ${c.map((n) => `"${n}"`).join(', ')}) VALUES (?, ${c.map(() => '?').join(', ')})`)
    try {
      tx(() => {
        for (const r of rows) {
          stmt.bind([t, ...c.map((n) => (typeof r[n] === 'boolean' ? (r[n] ? 1 : 0) : r[n]))]).stepReset()
        }
      })
    } finally {
      stmt.finalize()
    }
  },
  async saveMapImage(t: number, anchor: string, type: string, data: Uint8Array) {
    await ready
    run('INSERT OR REPLACE INTO map_images (translationId, anchor, type, data) VALUES (?, ?, ?, ?)', [t, anchor, type, data])
  },
  async finishImport() {
    await ready
    run(`INSERT INTO verses_fts(verses_fts) VALUES('rebuild')`)
    changed('translations', 'verses', 'study_notes', 'verse_marks', 'articles')
  },

  // Study data

  async tagsWithCounts() {
    await ready
    return all<Tag & { passageCount: number }>(
      `SELECT tags.*, COUNT(passage_tags.passageId) AS passageCount FROM tags
       LEFT JOIN passage_tags ON passage_tags.tagId = tags.id GROUP BY tags.id ORDER BY tags.name COLLATE NOCASE`,
    )
  },
  /** Most recently used first, so the topic being studied is always at hand. */
  async tagsByRecent() {
    await ready
    return all<Tag>('SELECT * FROM tags ORDER BY lastUsedAt DESC')
  },
  async tag(id: number) {
    await ready
    return one<Tag>('SELECT * FROM tags WHERE id = ?', [id]) ?? null
  },
  async createTag(name: string, color: number) {
    await ready
    const tag = createTagRow(name, color)
    changed('tags')
    return tag
  },
  async updateTag(tag: Tag) {
    await ready
    run('UPDATE tags SET name = ?, color = ?, description = ? WHERE id = ?', [tag.name.trim(), tag.color, tag.description, tag.id])
    changed('tags')
  },
  /** Deletes a topic, then any passage left with neither a topic nor a note. */
  async deleteTag(id: number) {
    await ready
    tx(() => {
      run('DELETE FROM tags WHERE id = ?', [id])
      deleteEmptyPassages()
    })
    changed(...STUDY)
  },

  async passagesInChapter(book: number, chapter: number) {
    await ready
    return withTags(all<Passage>('SELECT * FROM passages WHERE book = ? AND chapter = ? ORDER BY verseStart', [book, chapter]))
  },
  async passagesForTag(tagId: number) {
    await ready
    return withTags(all<Passage>(
      `SELECT passages.* FROM passages JOIN passage_tags ON passage_tags.passageId = passages.id
       WHERE passage_tags.tagId = ? ORDER BY book, chapter, verseStart, verseEnd`,
      [tagId],
    ))
  },
  async passagesWithNotes() {
    await ready
    return withTags(all<Passage>(`SELECT * FROM passages WHERE note != '' ORDER BY updatedAt DESC`))
  },
  async passage(id: number) {
    await ready
    return withTags(all<Passage>('SELECT * FROM passages WHERE id = ?', [id]))[0] ?? null
  },
  async findPassage(book: number, chapter: number, start: number, end: number) {
    await ready
    return withTags(all<Passage>('SELECT * FROM passages WHERE book = ? AND chapter = ? AND verseStart = ? AND verseEnd = ? LIMIT 1', [
      book, chapter, start, end,
    ]))[0] ?? null
  },
  async overlapping(book: number, chapter: number, start: number, end: number) {
    await ready
    return withTags(all<Passage>('SELECT * FROM passages WHERE book = ? AND chapter = ? AND verseStart <= ? AND verseEnd >= ? ORDER BY verseStart', [
      book, chapter, end, start,
    ]))
  },
  /** The owner's notes that mention verses `from`..`to` (each chapter·1000+verse) of a book. */
  async mentioning(book: number, from: number, to: number) {
    await ready
    return withTags(all<Passage>(
      `SELECT * FROM passages WHERE id IN (SELECT passageId FROM note_refs WHERE book = ? AND start <= ? AND "end" >= ?)
       ORDER BY book, chapter, verseStart`,
      [book, to, from],
    ))
  },
  async searchMine(q: string) {
    await ready
    return {
      passages: withTags(all<Passage>(`SELECT * FROM passages WHERE note LIKE '%' || ? || '%' ORDER BY updatedAt DESC LIMIT 200`, [q])),
      tags: all<Tag>(`SELECT * FROM tags WHERE name LIKE '%' || ?1 || '%' OR description LIKE '%' || ?1 || '%' ORDER BY name`, [q]),
    }
  },

  /** Saves a passage's note and topics; an empty passage is deleted instead. */
  async savePassage(p: Omit<Passage, 'id' | 'createdAt' | 'updatedAt'> & { id?: number }, tagIds: number[]) {
    await ready
    const note = p.note.trim()
    tx(() => {
      if (note === '' && tagIds.length === 0) {
        if (p.id) run('DELETE FROM passages WHERE id = ?', [p.id])
      } else {
        savePassageRow({ ...p, note, createdAt: 0, updatedAt: 0 }, tagIds)
      }
    })
    changed(...STUDY)
  },
  /** Changes a note in place; a passage left with no note and no topics goes. */
  async updateNote(id: number, note: string) {
    await ready
    tx(() => {
      const tagCount = Number(db.selectValue('SELECT COUNT(*) FROM passage_tags WHERE passageId = ?', [id]))
      if (note.trim() === '' && tagCount === 0) run('DELETE FROM passages WHERE id = ?', [id])
      else {
        run('UPDATE passages SET note = ?, updatedAt = ? WHERE id = ?', [note.trim(), Date.now(), id])
        indexNote(id, note)
      }
    })
    changed(...STUDY)
  },
  /** A new note on verses, or (book 0) on its own. */
  async addNote(book: number, chapter: number, start: number, end: number, note: string) {
    await ready
    if (note.trim() === '') return
    tx(() => savePassageRow({ book, chapter, verseStart: start, verseEnd: end, note: note.trim(), createdAt: 0, updatedAt: 0 }, []))
    changed(...STUDY)
  },
  async deletePassage(id: number) {
    await ready
    run('DELETE FROM passages WHERE id = ?', [id])
    changed(...STUDY)
  },

  /**
   * Turns a topical-index entry into one of the owner's topics: a topic of the same name (an existing one if there
   * is one) holding a passage for each verse the entry cites. Returns the topic's id.
   */
  async topicFromIndex(entry: Article, name: string) {
    await ready
    const ranges = new Map<string, [number, number, number, number]>()
    for (const m of entry.html.matchAll(/<a href="bible:v\/(\d{8})"[^>]*>(.*?)<\/a>/g)) {
      const id = m[1]
      const text = m[2].replace(/<[^>]+>/g, '')
      const [b, c, v] = [Number(id.slice(0, 2)), Number(id.slice(2, 5)), Number(id.slice(5))]
      // "Ex 6:16–20" or "16–20" carries its last verse in the link text.
      const last = Number(/[–—-]\s*(\d+)\s*$/.exec(text)?.[1])
      const end = last > v && !(text.split('–')[1] ?? '').includes(':') ? last : v
      ranges.set(`${b}.${c}.${v}.${end}`, [b, c, v, end])
    }
    return tx(() => {
      const tag = createTagRow(name, TAG_COLORS[Number(entry.id ?? 0) % TAG_COLORS.length])
      for (const [b, c, v, e] of ranges.values()) {
        const existing = withTags(all<Passage>('SELECT * FROM passages WHERE book = ? AND chapter = ? AND verseStart = ? AND verseEnd = ? LIMIT 1', [b, c, v, e]))[0]
        const tags = new Set([...(existing?.tags.map((t) => t.id) ?? []), tag.id])
        savePassageRow(existing?.passage ?? { book: b, chapter: c, verseStart: v, verseEnd: e, note: '', createdAt: 0, updatedAt: 0 }, [...tags])
      }
      changed(...STUDY)
      return tag.id
    })
  },

  async highlightsInChapter(book: number, chapter: number) {
    await ready
    return all<{ verse: number; color: number }>('SELECT verse, color FROM highlights WHERE book = ? AND chapter = ?', [book, chapter])
  },
  /** Every verse the owner has put in a note or topic, as ranges (for Search's "In my notes & topics"). */
  async passageRanges() {
    await ready
    return all<{ book: number; chapter: number; verseStart: number; verseEnd: number }>('SELECT book, chapter, verseStart, verseEnd FROM passages WHERE book > 0')
  },
  async highlights() {
    await ready
    return all<{ book: number; chapter: number; verse: number; color: number; createdAt: number }>('SELECT * FROM highlights ORDER BY book, chapter, verse')
  },
  async setHighlight(book: number, chapter: number, verses: number[], color: number | null) {
    await ready
    tx(() => {
      for (const v of verses) {
        if (color == null) run('DELETE FROM highlights WHERE book = ? AND chapter = ? AND verse = ?', [book, chapter, v])
        else run('INSERT OR REPLACE INTO highlights (book, chapter, verse, color, createdAt) VALUES (?, ?, ?, ?, ?)', [book, chapter, v, color, Date.now()])
      }
    })
    changed('highlights')
  },

  // Backup

  async exportStudy() {
    await ready
    return {
      tags: all<Tag>('SELECT * FROM tags'),
      passages: all<Passage>('SELECT * FROM passages'),
      links: all<{ passageId: number; tagId: number }>('SELECT * FROM passage_tags'),
      highlights: all<{ book: number; chapter: number; verse: number; color: number; createdAt: number }>('SELECT * FROM highlights'),
    }
  },
  /**
   * Adds a backup's study data. Topics merge by name; passages are added unless the same verses already carry the
   * same note; highlights overwrite. Returns how much was added.
   */
  async restoreStudy(data: {
    tags: Tag[]
    passages: (Passage & { tagIds: number[] })[]
    highlights: { book: number; chapter: number; verse: number; color: number; createdAt: number }[]
  }) {
    await ready
    const result = tx(() => {
      const tagIds = new Map<number, number>()
      let topics = 0
      for (const t of data.tags) {
        const existing = one<Tag>('SELECT * FROM tags WHERE name = ? LIMIT 1', [t.name.trim()])
        if (existing) tagIds.set(t.id, existing.id)
        else {
          topics++
          tagIds.set(t.id, run('INSERT INTO tags (name, color, description, createdAt, lastUsedAt) VALUES (?, ?, ?, ?, ?)', [
            t.name.trim(), t.color, t.description ?? '', t.createdAt, t.lastUsedAt,
          ]))
        }
      }
      let passages = 0
      for (const p of data.passages) {
        const tags = p.tagIds.map((id) => tagIds.get(id)).filter((id): id is number => id != null)
        const same = withTags(all<Passage>('SELECT * FROM passages WHERE book = ? AND chapter = ? AND verseStart = ? AND verseEnd = ? LIMIT 1', [
          p.book, p.chapter, p.verseStart, p.verseEnd,
        ]))[0]
        if (same && (same.passage.note === p.note || p.note.trim() === '')) {
          savePassageRow(same.passage, [...new Set([...same.tags.map((t) => t.id), ...tags])])
        } else {
          passages++
          const { tagIds: _, ...row } = p
          savePassageRow({ ...row, id: 0 }, tags)
        }
      }
      for (const h of data.highlights) {
        run('INSERT OR REPLACE INTO highlights (book, chapter, verse, color, createdAt) VALUES (?, ?, ?, ?, ?)', [h.book, h.chapter, h.verse, h.color, h.createdAt])
      }
      return { topics, passages, highlights: data.highlights.length }
    })
    changed(...STUDY, 'highlights')
    return result
  },
}

export type Api = typeof api

addEventListener('message', async (e: MessageEvent<{ id: number; method: keyof Api; args: unknown[] }>) => {
  const { id, method, args } = e.data
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await (api[method] as (...a: any[]) => unknown)(...args)
    postMessage({ type: 'result', id, result })
  } catch (err) {
    postMessage({ type: 'result', id, error: String((err as Error)?.message ?? err) })
  }
})
