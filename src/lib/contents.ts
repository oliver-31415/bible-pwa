// The study Bible's own contents, as its printed table of contents and indexes arrange them: introductions to each
// part of the Bible before its books, the theme articles in the order they follow the Bible's story, and the charts
// beside the books and verses they explain.

import { chapterName, getBook } from './data/books'
import type { Article } from './types'

/** The parts of the Bible, each with the introduction that comes before its books. */
export const PARTS = [
  { intro: 'otintro', title: 'Old Testament', books: [] as number[] },
  { intro: 'pentintro', title: 'The Pentateuch', books: range(1, 5) },
  { intro: 'histintro', title: 'The Historical Books', books: range(6, 17) },
  { intro: 'wisintro', title: 'The Wisdom and Lyrical Books', books: range(18, 22) },
  { intro: 'prophintro', title: 'The Prophetic Books', books: range(23, 39) },
  { intro: 'timeintro', title: 'Between the Testaments', books: [] },
  { intro: 'ntintro', title: 'New Testament', books: [] },
  { intro: 'gospintro', title: 'The Gospels and Acts', books: range(40, 44) },
  { intro: 'lettintro', title: 'The Letters and Revelation', books: range(45, 66) },
]

function range(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}

export const partOf = (book: number) => PARTS.find((p) => p.books.includes(book))

/** The author an essay or introduction opens with, in italics. */
export function byline(html: string) {
  return /^<p><i>([^<]+)<\/i><\/p>/.exec(html)?.[1].trim() ?? ''
}

export const isEssay = (a: { anchor: string }) => /^art\d+$/.test(a.anchor)
export const isChart = (a: { anchor: string }) => /^sbcht/.test(a.anchor) || a.anchor === 'harmony' || a.anchor === 'weights'

/** Where a chart stands: beside a verse, in a book's introduction, or in a part's introduction. */
export interface Place {
  /** Sorts charts into Bible order. */
  order: number
  /** The group it's listed under: a book, or a part of the Bible. */
  group: string
  /** "Romans 9:6", or "Introduction" for a chart in the book's introduction. */
  at: string
  /** What tapping "at" opens: a verse link or an article anchor. */
  href: string | null
}

const SECTION_CHART: Record<string, { before: number; intro: string }> = {
  prophintro: { before: 23, intro: 'prophintro' },
  timeintro: { before: 40, intro: 'timeintro' },
  ntintro: { before: 40, intro: 'ntintro' },
  lettintro: { before: 45, intro: 'lettintro' },
}

export function placeOf(anchor: string): Place {
  const verse = /^sbcht(\d{2})(\d{3})(\d{3})/.exec(anchor)
  if (verse) {
    const [b, c, v] = verse.slice(1).map(Number)
    return { order: b * 1e6 + c * 1e3 + v, group: getBook(b).name, at: `${chapterName(b)} ${c}:${v}`, href: `bible:v/${verse.slice(1).join('')}` }
  }
  const intro = /^sbchtintro(\d{2})/.exec(anchor)
  if (intro) {
    const b = Number(intro[1])
    return { order: b * 1e6, group: getBook(b).name, at: `Introduction to ${getBook(b).name}`, href: `bible:a/bk${intro[1]}` }
  }
  const section = /^sbcht([a-z]+intro)/.exec(anchor)
  if (section && SECTION_CHART[section[1]]) {
    const { before, intro } = SECTION_CHART[section[1]]
    const part = PARTS.find((p) => p.intro === intro)!
    // The New Testament's introduction comes after the time between the testaments.
    return { order: before * 1e6 - (intro === 'timeintro' ? 2 : 1), group: part.title, at: `Introduction to ${part.title.replace(/^The /, 'the ')}`, href: `bible:a/${intro}` }
  }
  // The harmony comes before Acts; the weights and measures at the back.
  if (anchor === 'harmony') return { order: 44 * 1e6 - 1, group: 'The Gospels', at: '', href: null }
  return { order: 1e9, group: 'Tables', at: '', href: null }
}

export interface Contents {
  intros: Map<string, Article>
  essays: Article[]
  charts: (Article & { place: Place })[]
}

/** Sorts the study Bible's articles (titles and the opening of each) into its contents. */
export function contentsOf(all: Article[]): Contents {
  // A second study Bible repeats the anchors; the first imported is used.
  const articles = all.filter((a, i) => all.findIndex((b) => b.anchor === a.anchor) === i)
  const intros = new Map(articles.filter((a) => /^bk\d+$/.test(a.anchor) || PARTS.some((p) => p.intro === a.anchor)).map((a) => [a.anchor, a]))
  const essays = articles.filter(isEssay)
  const charts = articles
    .filter((a) => isChart(a) && a.title.trim())
    .map((a) => ({ ...a, place: placeOf(a.anchor) }))
    .sort((a, b) => a.place.order - b.place.order)
  return { intros, essays, charts }
}

export const bookIntro = (book: number) => `bk${String(book).padStart(2, '0')}`
