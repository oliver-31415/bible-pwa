// The app's data model, matching the Android app's Room entities (bible-app/.../data/Entities.kt) so backups and
// behaviour carry over. Verse positions inside a chapter are packed as `chapter * 1000 + verse`.

export interface Translation {
  id: number
  abbreviation: string
  name: string
  importedAt: number
}

export interface Verse {
  id?: number
  translationId: number
  book: number
  chapter: number
  verse: number
  /** Verse text; poetry keeps its line breaks as '\n'. */
  text: string
  /** Starts a new paragraph in the source. */
  paragraph: boolean
  /** Set in poetry (Psalms, prophets, songs) so the reader indents it. */
  poetry: boolean
}

/** A section heading before `beforeVerse`, or inside it at character `offset` (-1 = before the verse). */
export interface Heading {
  translationId: number
  book: number
  chapter: number
  beforeVerse: number
  text: string
  offset: number
}

/**
 * One study note on the verses from `start` to `end` (each `chapter * 1000 + verse`). `html` keeps bold, italics and
 * links: `bible:v/BBCCCVVV` for a verse, `bible:a/<anchor>` for an article.
 */
export interface StudyNote {
  id?: number
  translationId: number
  book: number
  start: number
  end: number
  /** The note's lead, e.g. "3:16 For." */
  title: string
  html: string
}

export const CROSS_REFERENCE = 0
export const FOOTNOTE = 1

/** A cross-reference (kind 0) or translation footnote (1) after character `offset` of a verse. */
export interface VerseMark {
  id?: number
  translationId: number
  book: number
  /** `chapter * 1000 + verse` */
  pos: number
  kind: number
  label: string
  offset: number
  /** The words the mark is attached to. */
  phrase: string
  html: string
}

/**
 * A study Bible's article. The anchor's prefix says what it is: `sb…` sidebar or chart, `art…` essay, `bk…` book
 * introduction, `map…` map (`html` is `img:<zip path>|<zip path>…` while parsing: overview first, then its four
 * detail quarters; after import it is the stored image's key), `conc…` topical index entry.
 */
export interface Article {
  id?: number
  translationId: number
  anchor: string
  title: string
  html: string
}

/** What a parser hands the importer. translationId is 0 throughout until stored. */
export interface ParsedBible {
  title: string | null
  identifier: string | null
  verses: Verse[]
  headings: Heading[]
  notes: StudyNote[]
  articles: Article[]
  marks: VerseMark[]
}

// --- The owner's own study data, keyed by book/chapter/verse so it follows across translations. ---

export interface Tag {
  id: number
  name: string
  /** ARGB as a signed 32-bit int, as Android stores it. */
  color: number
  description: string
  createdAt: number
  lastUsedAt: number
}

/** A verse range within one chapter carrying a note and/or topics. Book 0 is a note on its own, with no verses. */
export interface Passage {
  id: number
  book: number
  chapter: number
  verseStart: number
  verseEnd: number
  note: string
  createdAt: number
  updatedAt: number
}

export interface PassageWithTags {
  passage: Passage
  tags: Tag[]
}

export interface Highlight {
  book: number
  chapter: number
  verse: number
  /** ARGB as a signed 32-bit int. */
  color: number
  createdAt: number
}

export interface ChapterRef {
  book: number
  chapter: number
}

/** A typed reference ("jn 3:16"); no verse means the whole chapter. Matches ReferenceParser.kt. */
export interface Reference {
  book: number
  chapter: number
  verse?: number
  verseEnd?: number
}

/** A reference found inside free text, with where it sits ([start, end) in UTF-16 units). Matches NoteLinks.kt. */
export interface FoundReference {
  start: number
  end: number
  book: number
  chapter: number
  verseStart: number
  verseEnd: number
}
