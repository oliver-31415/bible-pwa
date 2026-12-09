/** A canonical Protestant book, numbered 1..66 as Zefania's `bnumber` does. */
export interface Book {
  readonly number: number
  readonly name: string
  readonly short: string
  readonly aliases: readonly string[]
  readonly chapters: number
  readonly isNewTestament: boolean
}

function book(
  number: number,
  name: string,
  short: string,
  chapters: number,
  aliases: readonly string[] = [],
): Book {
  return { number, name, short, aliases, chapters, isNewTestament: number >= 40 }
}

export const BOOKS: readonly Book[] = [
  book(1, 'Genesis', 'Gen', 50, ['ge', 'gn']),
  book(2, 'Exodus', 'Exod', 40, ['ex', 'exo']),
  book(3, 'Leviticus', 'Lev', 27, ['le', 'lv']),
  book(4, 'Numbers', 'Num', 36, ['nu', 'nm', 'nb']),
  book(5, 'Deuteronomy', 'Deut', 34, ['dt', 'de']),
  book(6, 'Joshua', 'Josh', 24, ['jos', 'jsh']),
  book(7, 'Judges', 'Judg', 21, ['jdg', 'jg', 'jdgs']),
  book(8, 'Ruth', 'Ruth', 4, ['rth', 'ru']),
  book(9, '1 Samuel', '1 Sam', 31, ['1sa', '1s', '1 sm']),
  book(10, '2 Samuel', '2 Sam', 24, ['2sa', '2s', '2 sm']),
  book(11, '1 Kings', '1 Kgs', 22, ['1ki', '1k', '1kin']),
  book(12, '2 Kings', '2 Kgs', 25, ['2ki', '2k', '2kin']),
  book(13, '1 Chronicles', '1 Chr', 29, ['1ch', '1chron']),
  book(14, '2 Chronicles', '2 Chr', 36, ['2ch', '2chron']),
  book(15, 'Ezra', 'Ezra', 10, ['ezr']),
  book(16, 'Nehemiah', 'Neh', 13, ['ne']),
  book(17, 'Esther', 'Esth', 10, ['est', 'es']),
  book(18, 'Job', 'Job', 42, ['jb']),
  book(19, 'Psalms', 'Ps', 150, ['psalm', 'psa', 'pss', 'psm']),
  book(20, 'Proverbs', 'Prov', 31, ['pr', 'prv', 'pro']),
  book(21, 'Ecclesiastes', 'Eccl', 12, ['ec', 'ecc', 'qoh']),
  book(22, 'Song of Songs', 'Song', 8, ['sos', 'song of solomon', 'sng', 'canticles']),
  book(23, 'Isaiah', 'Isa', 66, ['is']),
  book(24, 'Jeremiah', 'Jer', 52, ['je', 'jr']),
  book(25, 'Lamentations', 'Lam', 5, ['la']),
  book(26, 'Ezekiel', 'Ezek', 48, ['eze', 'ezk']),
  book(27, 'Daniel', 'Dan', 12, ['da', 'dn']),
  book(28, 'Hosea', 'Hos', 14, ['ho']),
  book(29, 'Joel', 'Joel', 3, ['jl']),
  book(30, 'Amos', 'Amos', 9, ['am']),
  book(31, 'Obadiah', 'Obad', 1, ['ob']),
  book(32, 'Jonah', 'Jonah', 4, ['jnh', 'jon']),
  book(33, 'Micah', 'Mic', 7, ['mc']),
  book(34, 'Nahum', 'Nah', 3, ['na']),
  book(35, 'Habakkuk', 'Hab', 3, ['hb']),
  book(36, 'Zephaniah', 'Zeph', 3, ['zep', 'zp']),
  book(37, 'Haggai', 'Hag', 2, ['hg']),
  book(38, 'Zechariah', 'Zech', 14, ['zec', 'zc']),
  book(39, 'Malachi', 'Mal', 4, ['ml']),
  book(40, 'Matthew', 'Matt', 28, ['mt']),
  book(41, 'Mark', 'Mark', 16, ['mk', 'mrk', 'mr']),
  book(42, 'Luke', 'Luke', 24, ['lk', 'luk']),
  book(43, 'John', 'John', 21, ['jn', 'jhn', 'joh']),
  book(44, 'Acts', 'Acts', 28, ['ac', 'act']),
  book(45, 'Romans', 'Rom', 16, ['ro', 'rm']),
  book(46, '1 Corinthians', '1 Cor', 16, ['1co']),
  book(47, '2 Corinthians', '2 Cor', 13, ['2co']),
  book(48, 'Galatians', 'Gal', 6, ['ga']),
  book(49, 'Ephesians', 'Eph', 6, ['ephes']),
  book(50, 'Philippians', 'Phil', 4, ['php', 'pp']),
  book(51, 'Colossians', 'Col', 4, ['co']),
  book(52, '1 Thessalonians', '1 Thess', 5, ['1th', '1thes']),
  book(53, '2 Thessalonians', '2 Thess', 3, ['2th', '2thes']),
  book(54, '1 Timothy', '1 Tim', 6, ['1ti', '1tm']),
  book(55, '2 Timothy', '2 Tim', 4, ['2ti', '2tm']),
  book(56, 'Titus', 'Titus', 3, ['tit', 'ti']),
  book(57, 'Philemon', 'Phlm', 1, ['phm', 'philem']),
  book(58, 'Hebrews', 'Heb', 13, ['he']),
  book(59, 'James', 'Jas', 5, ['jm', 'jam']),
  book(60, '1 Peter', '1 Pet', 5, ['1pe', '1pt', '1p']),
  book(61, '2 Peter', '2 Pet', 3, ['2pe', '2pt', '2p']),
  book(62, '1 John', '1 John', 5, ['1jn', '1jo', '1j']),
  book(63, '2 John', '2 John', 1, ['2jn', '2jo', '2j']),
  book(64, '3 John', '3 John', 1, ['3jn', '3jo', '3j']),
  book(65, 'Jude', 'Jude', 1, ['jud', 'jd']),
  book(66, 'Revelation', 'Rev', 22, ['re', 'rv', 'apocalypse', 'revelations']),
]

const byNumber = new Map<number, Book>(BOOKS.map((b) => [b.number, b]))

/** Obadiah, Philemon, 2 John, 3 John, Jude: a lone number means a verse ("jude 24"). */
export const SINGLE_CHAPTER_BOOKS: ReadonlySet<number> = new Set([31, 57, 63, 64, 65])

export function getBook(number: number): Book {
  return byNumber.get(number) ?? book(number, `Book ${number}`, `B${number}`, 0)
}

export function bookName(number: number): string {
  return getBook(number).name
}

/** The name before a chapter number: one psalm is "Psalm 23", the book is "Psalms". */
export function chapterName(number: number): string {
  return number === 19 ? 'Psalm' : bookName(number)
}

export function chapterCount(number: number): number {
  return getBook(number).chapters
}

const ORDINALS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(first|1st|i)\s+/, '1'],
  [/^(second|2nd|ii)\s+/, '2'],
  [/^(third|3rd|iii)\s+/, '3'],
]

function norm(s: string): string {
  let t = s.toLowerCase().trim()
  for (const [re, n] of ORDINALS) t = t.replace(re, n)
  return t.replace(/[^a-z0-9]/g, '')
}

let cachedLookup: Array<readonly [string, Book]> | null = null

function lookup(): Array<readonly [string, Book]> {
  if (cachedLookup === null) {
    cachedLookup = BOOKS.flatMap((b) =>
      [b.name, b.short, ...b.aliases].map((label) => [norm(label), b] as const),
    )
  }
  return cachedLookup
}

/** Resolves a typed book name ("jn", "1 cor", "Song of Solomon") to a book, preferring exact matches. */
export function findBook(query: string): Book | null {
  const q = norm(query)
  if (q.length === 0) return null
  const table = lookup()
  const exact = table.find(([key]) => key === q)
  if (exact) return exact[1]
  const namePrefix = BOOKS.find((b) => norm(b.name).startsWith(q))
  if (namePrefix) return namePrefix
  return table.find(([key]) => key.startsWith(q))?.[1] ?? null
}

/** Books whose name or abbreviation starts with the query, for filtering the navigator. */
export function filterBooks(query: string): Book[] {
  const q = norm(query)
  if (q.length === 0) return [...BOOKS]
  return BOOKS.filter((b) => [b.name, b.short, ...b.aliases].some((label) => norm(label).startsWith(q)))
}
