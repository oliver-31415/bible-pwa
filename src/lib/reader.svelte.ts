// The reader's state, as ReaderViewModel on Android: which translation, which chapter, where to jump next, the
// recent places, and the "Back" offered after a jump. The reading position survives restarts.

import { db, onChange } from './db/client.svelte'
import { settings } from './settings.svelte'
import { nav } from './nav.svelte'
import { label } from './labels'
import type { ChapterRef, Translation } from './types'
import { mark } from './launch'

/** Where the reader should go next. `id` makes repeated jumps to the same verse distinct. */
export interface Target {
  book: number
  chapter: number
  verse: number
  flash: boolean
  /** The last verse of a passage to flash with [verse]; a single verse leaves it out. */
  through?: number
  id: number
}

export interface Place {
  book: number
  chapter: number
  verse: number
}

const POSITION = 'bible.position'
const RECENTS = 'bible.recents'

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private browsing.
  }
}

class Reader {
  translations = $state<Translation[] | null>(null)
  private chosen = $state<number>(0)
  chapters = $state<ChapterRef[]>([])
  current = $state<ChapterRef>({ book: 43, chapter: 1 })
  visibleVerse = $state(1)
  /** Reading down tucks the bar away and shrinks the chapter capsule, as Books does; scrolling up brings them back. */
  chromeHidden = $state(false)
  target = $state<Target | null>(null)
  recents = $state<Place[]>(read(RECENTS, []))
  /** Study data on hand: books with introductions, maps, essays, and whether any notes or marks exist. */
  introBooks = $state<Set<number>>(new Set())
  hasMaps = $state(false)
  hasArticles = $state(false)
  hasStudy = $state(false)
  /** The Bibles that brought study notes, marked as such in Settings. */
  studyIds = $state(new Set<number>())

  get translation(): Translation | null {
    const list = this.translations
    if (!list || list.length === 0) return null
    return list.find((t) => t.id === this.chosen) ?? list[0]
  }

  async start() {
    const p = read<{ translationId: number } & Place>(POSITION, { translationId: 0, book: 43, chapter: 1, verse: 1 })
    // Open in the default translation when one is set; a switch in the reader lasts for the session.
    this.chosen = settings.value.defaultTranslation || p.translationId
    this.current = { book: p.book, chapter: p.chapter }
    this.visibleVerse = p.verse
    this.target = { book: p.book, chapter: p.chapter, verse: p.verse, flash: false, id: Date.now() }
    addEventListener('pagehide', () => this.savePosition())
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && this.savePosition())
    await this.loadTranslations()
    onChange(['translations'], () => this.loadTranslations())
    onChange(['translations', 'study_notes', 'verse_marks', 'articles'], () => this.loadStudy())
    this.loadStudy()
  }

  private async loadTranslations() {
    this.translations = (await db.translations()) as unknown as Translation[]
    mark('bibles')
    const t = this.translation
    this.chapters = t ? await db.chapters(t.id) : []
  }

  private async loadStudy() {
    const [intros, maps, essays, study] = await Promise.all([
      db.articleTitles('bk'), db.articleTitles('map'), db.articleTitles('art'), db.studyTranslations(),
    ])
    this.introBooks = new Set(intros.map((a) => Number(a.anchor.slice(2))).filter((n) => n > 0))
    this.hasMaps = maps.length > 0
    this.hasArticles = essays.some((a) => /^art\d+$/.test(a.anchor))
    this.hasStudy = study.annotated.length > 0 || study.marked.length > 0
    this.studyIds = new Set(study.annotated)
  }

  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private persist() {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.savePosition(), 400)
  }

  /** Written at once when the app goes to the background too: iOS may suspend it before the debounce fires. */
  savePosition() {
    clearTimeout(this.saveTimer)
    write(POSITION, { translationId: this.translation?.id ?? this.chosen, ...this.current, verse: this.visibleVerse })
  }

  onChapterShown(ref: ChapterRef) {
    if (ref.book === this.current.book && ref.chapter === this.current.chapter) return
    this.current = ref
    this.visibleVerse = 1
    this.chromeHidden = false
    this.persist()
  }

  onVisibleVerse(verse: number) {
    if (this.visibleVerse === verse) return
    this.visibleVerse = verse
    this.persist()
  }

  private addRecent(p: Place) {
    const list = [p, ...this.recents.filter((r) => !(r.book === p.book && r.chapter === p.chapter))].slice(0, 8)
    this.recents = list
    write(RECENTS, list)
  }

  /**
   * Jumps somewhere, flashing the verse, or the passage up to [through]. Unless it's the same chapter, the old place
   * is offered as "Back" and both go into recents.
   */
  jumpTo(book: number, chapter: number, verse?: number, offerBack = true, through?: number) {
    const from: Place = { ...this.current, verse: this.visibleVerse }
    const last = verse != null && through != null && through > verse ? through : undefined
    this.target = { book, chapter, verse: verse ?? 1, flash: verse != null, through: last, id: Date.now() + Math.random() }
    if (book === from.book && chapter === from.chapter) return
    this.addRecent(from)
    this.addRecent({ book, chapter, verse: verse ?? 1 })
    if (offerBack) {
      nav.say(`From ${label(from.book, from.chapter)}`, { label: 'Back', run: () => this.jumpTo(from.book, from.chapter, from.verse, false) })
    }
  }

  consumeTarget(t: Target) {
    if (this.target?.id === t.id) this.target = null
    this.current = { book: t.book, chapter: t.chapter }
    this.visibleVerse = t.verse
    this.persist()
  }

  async selectTranslation(id: number) {
    if (this.translation?.id === id) return
    this.chosen = id
    this.chapters = await db.chapters(id)
    this.target = { ...this.current, verse: this.visibleVerse, flash: false, id: Date.now() }
    this.persist()
  }

  /** Deleting the Bible being read keeps the place in whichever one takes over. */
  async deleteTranslation(id: number) {
    if (settings.value.defaultTranslation === id) settings.update({ defaultTranslation: 0 })
    await db.deleteTranslation(id)
    if (this.chosen === id) this.chosen = 0
  }
}

export const reader = new Reader()
