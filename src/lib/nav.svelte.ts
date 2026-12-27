// Navigation: a stack of full screens over the reader (pushed and popped like UINavigationController, with the
// interactive edge swipe back), one sheet at a time, and alerts. There is no browser chrome in a home-screen app,
// so the app owns Back; the stack also mirrors into history so the hardware/gesture back on other platforms works.

import type { StatusTone } from './settings.svelte'

export type Screen =
  | { kind: 'reader' }
  | { kind: 'library'; tab?: 'topics' | 'notes' | 'highlights' | 'index' }
  | { kind: 'topic'; tagId: number }
  | { kind: 'search'; query?: string }
  | { kind: 'settings' }
  | { kind: 'atlas'; book?: number; chapter?: number; place?: string; places?: string[]; title?: string; journey?: string; stop?: number; era?: number; lands?: string; stage?: number }
  /** Everyone; or, with `relate`, choosing who to compare: with nobody yet ('') or with that person. */
  | { kind: 'people'; book?: number; chapter?: number; relate?: string }
  /** A family tree: a ready-made chart, one person's, a question's, or the line between two people. */
  | { kind: 'family'; chart?: string; person?: string; question?: string; with?: string }

export interface OriginalUsesState {
  strongs: string[]
  /** A phrase rather than one word, and how close its words have to be. */
  phrase?: import('./original/phrase').Phrase
  together?: import('./original/phrase').Together
  /** The list this one was opened from, by choosing words in one of its verses. */
  from?: OriginalUsesState
  lemma: string
  translit: string
  gloss: string
  bookFilter: number | null
  renderingFilter: string | null
  scrollTop: number
  shown: number
  picked?: string | null
}

export interface NoteDraft {
  book: number
  chapter: number
  start: number
  end: number
  seed?: string
}

export type SheetRequest =
  | { kind: 'navigator' }
  | { kind: 'study'; ref: { book: number; chapter: number } | null; start: number; end: number; place?: StudyPlace }
  | { kind: 'compare'; book: number; chapter: number; start: number; end: number }
  | { kind: 'annotate'; book: number; chapter: number; start: number; end: number; passageId?: number; focusNote?: boolean; seed?: string }
  | { kind: 'reading' }
  /** Search's "Books to search": the books chosen now (null for all), and where Done sends the new choice. */
  | { kind: 'books'; chosen: { from: number; to: number } | null; ondone: (range: { from: number; to: number } | null) => void }
  | { kind: 'import'; files: File[] }
  | { kind: 'addVerse'; tagId: number }
  | { kind: 'topicEdit'; tagId?: number }
  | { kind: 'original'; book?: number; chapter?: number; span?: import('./original/match').WordSpan; strongs?: string[]; uses?: OriginalUsesState }

/** Where someone was in the study sheet when they followed a link out of it, so swiping back returns there. */
export interface StudyPlace {
  article?: string | null
  notesScroll?: number
  articleScroll?: number
  tab?: 'notes' | 'crossrefs' | 'footnotes'
  verse?: number | null
}

export interface AlertRequest {
  title: string
  message?: string
  actions: { label: string; role?: 'cancel' | 'destructive'; run?: () => void }[]
}

class Nav {
  stack = $state<Screen[]>([{ kind: 'reader' }])
  sheet = $state<SheetRequest | null>(null)
  alert = $state<AlertRequest | null>(null)
  toast = $state<{ text: string; action?: { label: string; run: () => void }; id: number } | null>(null)
  /**
   * Study sheets left by following a link, newest last. The reader shows a "‹ Notes" breadcrumb that reopens the
   * last one where it was, as Android's back swipe does; iOS shows the same idea as "‹ App" in the status bar.
   */
  trail = $state<SheetRequest[]>([])
  /**
   * A screen left to read a verse (a journey or place in the atlas, or a family tree), which the reader's breadcrumb reopens as it was.
   * Going anywhere else lets it go.
   */
  back = $state<{ screen: Screen; label: string } | null>(null)
  /** The verse the open study sheet has stepped to with its arrows; the reader keeps it selected and in view. */
  studyVerse = $state<number | null>(null)
  /** Pending in-place note draft requested from a sheet (e.g. "Add to note" in the word card). */
  noteDraft = $state<NoteDraft | null>(null)

  /** The title a screen shows, which the next screen's Back button repeats, as UINavigationController does. */
  titles = $state<Record<number, string>>({})

  /** What each screen shows under the status bar, and whether a sheet dims the page; App sets theme-color from them. */
  tones = $state<Record<number, StatusTone>>({})
  /** Screens with the grouped background, which also fills the landscape margins beside them. */
  grouped = $state<Record<number, boolean>>({})
  /** A screen whose bottom edge isn't its background (the atlas's map): the CSS colour variable there. */
  bottoms = $state<Record<number, string>>({})
  dimmed = $state(false)

  /** The previous screen's title for screen `depth`'s Back button. */
  backTitle(depth: number) {
    return this.titles[depth - 1] ?? 'Back'
  }

  /** A popped screen's title and status-bar tone go with it, so the next screen pushed there doesn't inherit them. */
  private forget(depth: number) {
    delete this.titles[depth]
    delete this.tones[depth]
    delete this.grouped[depth]
    delete this.bottoms[depth]
  }

  get top() {
    return this.stack[this.stack.length - 1]
  }

  push(screen: Screen) {
    // A new screen covers the reader, so the sheet over it goes (the undimmed study sheet would sit on top).
    this.sheet = null
    this.back = null
    this.stack = [...this.stack, screen]
    history.pushState({ depth: this.stack.length }, '')
  }

  /** True while the top screen slides away. */
  popping = $state(false)
  /** History moves the app made itself, whose popstate events it should ignore. */
  skip = 0

  /**
   * Back one screen. Called by the back button, the edge swipe (already off screen, so not animated) and the
   * browser's own back.
   */
  pop(fromHistory = false, animated = true) {
    if (this.stack.length <= 1 || this.popping) return
    if (!fromHistory) {
      this.skip++
      history.back()
    }
    const gone = this.stack.length - 1
    if (!animated) {
      this.stack = this.stack.slice(0, -1)
      this.forget(gone)
      return
    }
    this.popping = true
    // As long as the layer's slide (App: .layer transition), so it isn't cut short.
    setTimeout(() => {
      this.stack = this.stack.slice(0, -1)
      this.forget(gone)
      this.popping = false
    }, 380)
  }

  /** Back to the reader, closing every screen. */
  home() {
    const n = this.stack.length - 1
    if (n <= 0) return
    this.sheet = null
    for (let d = 1; d <= n; d++) this.forget(d)
    this.stack = this.stack.slice(0, 1)
    this.skip++
    history.go(-n)
  }

  open(sheet: SheetRequest) {
    this.studyVerse = null
    this.sheet = sheet
  }

  close() {
    this.sheet = null
  }

  confirm(alert: AlertRequest) {
    this.alert = alert
  }

  say(text: string, action?: { label: string; run: () => void }) {
    this.toast = { text, action, id: Date.now() }
  }
}

export const nav = new Nav()

history.replaceState({ depth: 1 }, '')
addEventListener('popstate', (e: PopStateEvent) => {
  if (nav.skip > 0) {
    nav.skip--
    return
  }
  const depth = (e.state?.depth as number) ?? 1
  if (nav.sheet) {
    nav.close()
    history.pushState({ depth: nav.stack.length }, '')
    return
  }
  if (nav.stack.length > depth) nav.pop(true)
})
