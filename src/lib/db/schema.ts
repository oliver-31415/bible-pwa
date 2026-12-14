// The database, table for table as the Android app's Room schema, with FTS5 in place of FTS4 (the WebAssembly
// SQLite build carries FTS5). Map images live here too, so one file in the browser's private storage holds it all.

export const SCHEMA_VERSION = 1

/**
 * How to bring a database file up from an older version: MIGRATIONS[n] takes version n - 1 to n (ALTER TABLE …), run
 * in one transaction at startup. SCHEMA itself always describes the newest version, for new files. Bump
 * SCHEMA_VERSION with each entry.
 */
export const MIGRATIONS: Record<number, string> = {}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS translations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  abbreviation TEXT NOT NULL,
  name TEXT NOT NULL,
  importedAt INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS verses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  translationId INTEGER NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
  book INTEGER NOT NULL,
  chapter INTEGER NOT NULL,
  verse INTEGER NOT NULL,
  text TEXT NOT NULL,
  paragraph INTEGER NOT NULL DEFAULT 0,
  poetry INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS verses_ref ON verses(translationId, book, chapter, verse);

-- External-content index over verses; rebuilt after a Bible is added or removed.
CREATE VIRTUAL TABLE IF NOT EXISTS verses_fts USING fts5(
  text, content='verses', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS headings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  translationId INTEGER NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
  book INTEGER NOT NULL,
  chapter INTEGER NOT NULL,
  beforeVerse INTEGER NOT NULL,
  text TEXT NOT NULL,
  "offset" INTEGER NOT NULL DEFAULT -1
);
CREATE INDEX IF NOT EXISTS headings_ref ON headings(translationId, book, chapter);

CREATE TABLE IF NOT EXISTS study_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  translationId INTEGER NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
  book INTEGER NOT NULL,
  start INTEGER NOT NULL,
  "end" INTEGER NOT NULL,
  title TEXT NOT NULL,
  html TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS study_notes_ref ON study_notes(translationId, book, start);

CREATE TABLE IF NOT EXISTS verse_marks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  translationId INTEGER NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
  book INTEGER NOT NULL,
  pos INTEGER NOT NULL,
  kind INTEGER NOT NULL,
  label TEXT NOT NULL,
  "offset" INTEGER NOT NULL,
  phrase TEXT NOT NULL,
  html TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS verse_marks_ref ON verse_marks(translationId, book, pos);
CREATE INDEX IF NOT EXISTS verse_marks_book ON verse_marks(book, pos);

CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  translationId INTEGER NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
  anchor TEXT NOT NULL,
  title TEXT NOT NULL,
  html TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS articles_anchor ON articles(translationId, anchor);
CREATE INDEX IF NOT EXISTS articles_by_anchor ON articles(anchor);

-- A stitched map image, keyed by its article.
CREATE TABLE IF NOT EXISTS map_images (
  translationId INTEGER NOT NULL REFERENCES translations(id) ON DELETE CASCADE,
  anchor TEXT NOT NULL,
  type TEXT NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (translationId, anchor)
);

-- The owner's own study data, keyed by book/chapter/verse so it follows across translations.
CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE,
  color INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  createdAt INTEGER NOT NULL,
  lastUsedAt INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS tags_name ON tags(name);

CREATE TABLE IF NOT EXISTS passages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book INTEGER NOT NULL,
  chapter INTEGER NOT NULL,
  verseStart INTEGER NOT NULL,
  verseEnd INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS passages_ref ON passages(book, chapter);

CREATE TABLE IF NOT EXISTS passage_tags (
  passageId INTEGER NOT NULL REFERENCES passages(id) ON DELETE CASCADE,
  tagId INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (passageId, tagId)
);
CREATE INDEX IF NOT EXISTS passage_tags_tag ON passage_tags(tagId);

CREATE TABLE IF NOT EXISTS note_refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  passageId INTEGER NOT NULL REFERENCES passages(id) ON DELETE CASCADE,
  book INTEGER NOT NULL,
  start INTEGER NOT NULL,
  "end" INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS note_refs_ref ON note_refs(book, start);
CREATE INDEX IF NOT EXISTS note_refs_passage ON note_refs(passageId);

CREATE TABLE IF NOT EXISTS highlights (
  book INTEGER NOT NULL,
  chapter INTEGER NOT NULL,
  verse INTEGER NOT NULL,
  color INTEGER NOT NULL,
  createdAt INTEGER NOT NULL,
  PRIMARY KEY (book, chapter, verse)
);
`
