<script lang="ts" module>
  import type { Heading, PassageWithTags, Verse, VerseMark } from '../types'
  import { repeatsOpening } from '../data/headings'

  type Item =
    | { kind: 'header'; key: string }
    | { kind: 'heading'; key: string; text: string; afterHeading: boolean; superscription: boolean }
    | { kind: 'verse'; key: string; verse: Verse; inner: Heading[]; gapAbove: boolean }
    | { kind: 'notes'; key: string; afterVerse: number; passages: PassageWithTags[] }
    | { kind: 'draft'; key: string; afterVerse: number; start: number; end: number }

  /** A psalm's superscription ("A Psalm of David.") is a sentence and part of scripture; its editorial title isn't. */
  function isSuperscription(h: Heading) {
    return h.book === 19 && h.beforeVerse === 1 && h.text.trimEnd().endsWith('.')
  }

  function buildRows(
    verses: Verse[],
    headings: Heading[],
    passages: PassageWithTags[],
    showHeadings: boolean,
    showNotes: boolean,
    draft: [number, number] | null,
  ): Item[] {
    const rows: Item[] = [{ kind: 'header', key: 'header' }]
    const first = new Map(verses.map((v) => [v.verse, v.text]))
    const before = new Map<number, Heading[]>()
    for (const h of headings) {
      if (h.offset >= 0) continue
      if (!(showHeadings || h.text.startsWith('[') || isSuperscription(h))) continue
      // A heading that only repeats its verse's opening words reads as the verse printed twice.
      if (repeatsOpening(h.text, first.get(h.beforeVerse) ?? '')) continue
      before.set(h.beforeVerse, [...(before.get(h.beforeVerse) ?? []), h])
    }
    const inner = new Map<number, Heading[]>()
    if (showHeadings) {
      for (const h of headings.filter((h) => h.offset >= 0).sort((a, b) => a.offset - b.offset)) {
        inner.set(h.beforeVerse, [...(inner.get(h.beforeVerse) ?? []), h])
      }
    }
    let hi = 0
    let previous: Verse | null = null
    verses.forEach((v, i) => {
      const hs = before.get(v.verse) ?? []
      hs.forEach((h, k) => rows.push({ kind: 'heading', key: `h${hi++}`, text: h.text, afterHeading: k > 0, superscription: isSuperscription(h) }))
      // A gap marks a new paragraph, or the switch between prose and poetry.
      const gap = previous != null && hs.length === 0 && ((v.paragraph && !v.poetry) || v.poetry !== previous.poetry)
      rows.push({ kind: 'verse', key: `v${v.verse}`, verse: v, inner: inner.get(v.verse) ?? [], gapAbove: gap })
      // A passage shows after the verse it ends on, or the last present verse before it when this translation omits
      // its end verse (Acts 8:37) or has fewer verses.
      const next = verses[i + 1]?.verse ?? Infinity
      const low = i === 0 ? -Infinity : v.verse
      const ending = passages.filter((p) => p.passage.verseEnd >= low && p.passage.verseEnd < next)
      if (ending.length && showNotes) rows.push({ kind: 'notes', key: `n${v.verse}`, afterVerse: v.verse, passages: ending })
      if (draft && draft[1] >= low && draft[1] < next) rows.push({ kind: 'draft', key: `d${v.verse}`, afterVerse: v.verse, start: draft[0], end: draft[1] })
      previous = v
    })
    return rows
  }

  /** Verse text split around mid-verse headings, with footnote markers where the translation places them. */
  function splitVerse(verse: Verse, inner: Heading[], footnotes: VerseMark[]) {
    const cuts = inner.map((h) => Math.min(Math.max(h.offset, 0), verse.text.length)).sort((a, b) => a - b)
    const bounds = [0, ...cuts, verse.text.length]
    const pieces: Bit[][] = []
    for (let i = 0; i < bounds.length - 1; i++) {
      const [a, b] = [bounds[i], Math.max(bounds[i + 1], bounds[i])]
      const raw = verse.text.slice(a, b)
      const lead = raw.length - raw.trimStart().length
      const part = raw.trim()
      const here = footnotes.filter((m) => (i === 0 ? m.offset <= b : m.offset > a && m.offset <= b)).sort((x, y) => x.offset - y.offset)
      const out: Bit[] = []
      let at = 0
      // Where each run of text starts in the verse, for selecting words and finding place names.
      const base = a + lead
      for (const m of here) {
        const cut = Math.min(Math.max(m.offset - a - lead, at), part.length)
        out.push({ text: part.slice(at, cut), src: base + at })
        out.push({ text: m.label || '*', src: -1, mark: m })
        at = cut
      }
      out.push({ text: part.slice(at), src: base + at })
      pieces.push(out)
    }
    return pieces
  }

  type Bit = { text: string; src: number; mark?: VerseMark }
  /** A place or person named in the text, and what tapping the name opens. */
  type Mention = { start: number; end: number; place?: string; person?: string }
  /** A run of a verse's text, from character `src`; `glue` keeps it on the line of the word before (an em dash). */
  type Segment = { text: string; src: number; name?: Mention; glue: boolean }

  /**
   * A run of text cut where names start and end, so each can be a link, and before an em dash that follows a
   * word, so the dash can be glued to it: left alone, a line can break before the dash and strand it.
   */
  function segments(text: string, src: number, mentions: Mention[]): Segment[] {
    const cuts = new Set([0, text.length])
    for (const m of mentions) {
      const a = m.start - src
      const b = m.end - src
      if (b <= 0 || a >= text.length) continue
      cuts.add(Math.max(a, 0))
      cuts.add(Math.min(b, text.length))
    }
    for (let i = 1; i < text.length; i++) if (text[i] === '—' && /\S/.test(text[i - 1])) cuts.add(i)
    const sorted = [...cuts].sort((x, y) => x - y)
    const out: Segment[] = []
    for (let k = 0; k < sorted.length - 1; k++) {
      const [a, b] = [sorted[k], sorted[k + 1]]
      if (a >= b) continue
      const name = mentions.find((m) => m.start - src <= a && m.end - src >= b)
      out.push({ text: text.slice(a, b), src: src + a, name, glue: a > 0 && text[a] === '—' && /\S/.test(text[a - 1]) })
    }
    return out
  }

  /** Keeps an em dash on the line of the word before it; left alone, a line can break before it and strand it. */
  export function glueDashes(s: string) {
    return s.replace(/(?<=\S)—/g, '⁠—')
  }
</script>

<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte'
  import { db, onChange } from '../db/client.svelte'
  import { settings, highlightFill, tagColor, SPACING, MARGINS } from '../settings.svelte'
  import { reader } from '../reader.svelte'
  import { nav } from '../nav.svelte'
  import { getBook } from '../data/books'
  import { BookOpen } from '@lucide/svelte'
  import { draftFor } from '../drafts'
  import { mark } from '../launch'
  import NoteEditor from '../ui/NoteEditor.svelte'
  import LinkedNote from '../ui/LinkedNote.svelte'
  import type { FoundReference } from '../types'
  import { loadAtlas } from '../atlas/atlas'
  import { loadPeople, type People } from '../people/people'
  import { spanBetween, within, wordAround, type WordSpan } from '../original/match'
  import { seedNoteText } from '../original/study'

  let {
    translationId,
    book,
    chapter,
    isCurrent,
    selection,
    reveal = null,
    draft = null,
    words = null,
    ontap,
    onwords,
    onplace,
    onperson,
    onblank,
    ondraftdone,
    ontopicsfor,
  }: {
    translationId: number
    book: number
    chapter: number
    isCurrent: boolean
    selection: Set<number>
    /** A verse to keep in view above the study sheet (its arrows, or opening it). */
    reveal?: number | null
    /** Verses a new note is being written on, in place (with optional seeded text from a word card). */
    draft?: { start: number; end: number; seed?: string } | null
    /** Words chosen by pressing and holding, on this chapter. */
    words?: WordSpan | null
    ontap: (v: number) => void
    /** Words chosen, changed with the handles, or let go (null). */
    onwords: (span: WordSpan | null) => void
    /** A place name in the text tapped. */
    onplace: (verse: number, placeId: string) => void
    /** Someone's name in the text tapped. */
    onperson: (verse: number, key: string) => void
    /** A tap on the page off the verses (a heading, the margin). */
    onblank?: () => void
    ondraftdone: () => void
    ontopicsfor: (start: number, end: number, passageId?: number) => void
  } = $props()

  let verses = $state<Verse[]>([])
  let headings = $state<Heading[]>([])
  let highlights = $state(new Map<number, number>())
  let passages = $state<PassageWithTags[]>([])
  let footnotes = $state(new Map<number, VerseMark[]>())
  let loaded = $state(false)
  let studyLoaded = $state(false)
  let editingId = $state<number | null>(null)
  let editingSeed = $state<string | null>(null)
  /** The verses a jump landed on, lit briefly: one verse, or a whole passage. */
  let flashing = $state<{ from: number; to: number } | null>(null)
  let flashes = 0
  let scroller: HTMLDivElement

  async function loadText() {
    const [v, h] = await Promise.all([db.chapter(translationId, book, chapter), db.headings(translationId, book, chapter)])
    verses = v
    headings = h
    loaded = true
    // The first chapter on screen ends the app's start-up (see launch.ts).
    requestAnimationFrame(() => mark('text'))
  }
  async function loadStudy() {
    const [hl, ps, fn] = await Promise.all([
      db.highlightsInChapter(book, chapter), db.passagesInChapter(book, chapter), db.footnotes(translationId, book, chapter),
    ])
    highlights = new Map(hl.map((h) => [h.verse, h.color]))
    passages = ps
    const byVerse = new Map<number, VerseMark[]>()
    for (const m of fn) byVerse.set(m.pos % 1000, [...(byVerse.get(m.pos % 1000) ?? []), m])
    footnotes = byVerse
    studyLoaded = true
  }

  onMount(() => {
    loadText()
    loadStudy()
    const a = onChange(['verses'], loadText)
    const b = onChange(['highlights', 'passages', 'passage_tags', 'tags', 'verse_marks'], loadStudy)
    return () => { a(); b() }
  })

  // A new note on verses already inside one passage edits that passage's note instead: the exact passage if there is
  // one, otherwise the only one around them.
  const matched = $derived.by(() => {
    if (!draft || !studyLoaded) return null
    const around = passages.filter((p) => p.passage.verseStart <= draft.start && p.passage.verseEnd >= draft.end)
    return passages.find((p) => p.passage.verseStart === draft.start && p.passage.verseEnd === draft.end) ?? (around.length === 1 ? around[0] : null)
  })
  const draftRange = $derived(draft && studyLoaded && !matched ? draft : null)
  $effect(() => {
    if (!draft || !matched) return
    const exact = matched.passage.verseStart === draft.start && matched.passage.verseEnd === draft.end
    // Inside a wider passage, plain Write a note offers the choice in the sheet; Add to note appends straight to it.
    if (exact || draft.seed) {
      editingSeed = draft.seed ?? null
      editingId = matched.passage.id
    } else {
      untrack(() => nav.open({ kind: 'annotate', book, chapter, start: draft!.start, end: draft!.end, focusNote: true }))
    }
    ondraftdone()
  })

  // Keep a newly opened in-place editor in view.
  $effect(() => {
    const sel = editingId != null ? '.notes .editor' : draftRange ? '.draft .editor' : null
    if (!sel || !isCurrent || !scroller) return
    tick().then(() => scroller.querySelector<HTMLElement>(sel)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  })

  const s = $derived(settings.value)
  const rows = $derived(buildRows(verses, headings, passages, s.headings, s.marginNotes, draftRange ? [draftRange.start, draftRange.end] : null))
  const passageAt = (v: number) => (s.marginNotes ? passages.find((p) => p.passage.verseStart <= v && p.passage.verseEnd >= v) : undefined)
  const barColor = (p: PassageWithTags) => (p.tags[0] ? tagColor(p.tags[0].color) : 'var(--separator-opaque)')
  const fillOf = (v: number) => (selection.has(v) ? 'select' : highlights.get(v) ?? null)

  /** How a verse row's background joins its neighbours: same fill above/below and no paragraph gap between. */
  function joins(i: number, dir: -1 | 1) {
    const row = rows[i]
    const other = rows[i + dir]
    if (row?.kind !== 'verse' || other?.kind !== 'verse') return false
    const lower = dir === 1 ? other : row
    return !lower.gapAbove && fillOf(row.verse.verse) === fillOf(other.verse.verse)
  }

  function verseBar(i: number) {
    const row = rows[i]
    if (row.kind !== 'verse') return null
    const v = row.verse.verse
    const p = passageAt(v)
    const prev = rows[i - 1]
    const next = rows[i + 1]
    if (p) {
      return {
        color: barColor(p),
        above: prev?.kind === 'verse' && p.passage.verseStart <= prev.verse.verse,
        below: (next?.kind === 'verse' && p.passage.verseEnd >= next.verse.verse) ||
          (next?.kind === 'notes' && next.passages.some((x) => x.passage.id === p.passage.id)) || false,
      }
    }
    // A note being written: its bar runs from the verses down into the editor.
    if (draftRange && v >= draftRange.start && v <= draftRange.end) {
      return {
        color: 'var(--separator-opaque)',
        above: prev?.kind === 'verse' && prev.verse.verse >= draftRange.start,
        below: (next?.kind === 'verse' && next.verse.verse <= draftRange.end) || next?.kind === 'draft',
      }
    }
    return null
  }

  // Places the atlas knows and people in the family trees, underlined and opening them; worked out per chapter, once
  // both have loaded. A town and a man of the same name are told apart by the verses each is listed for.
  let atlas = $state<Awaited<ReturnType<typeof loadAtlas>> | null>(null)
  let people = $state.raw<People | null>(null)
  $effect(() => {
    if ((s.placeLinks || s.personLinks) && !atlas) loadAtlas().then((a) => (atlas = a)).catch(() => {})
    if (s.personLinks && !people) loadPeople().then((p) => (people = p)).catch(() => {})
  })
  const mentions = $derived.by(() => {
    const m = new Map<number, Mention[]>()
    if (!atlas || !(s.placeLinks || s.personLinks)) return m
    for (const v of verses) {
      const places = atlas.mentions(book, chapter, v.verse, v.text)
      const found: Mention[] = s.placeLinks ? places.map((x) => ({ start: x.start, end: x.end, place: x.place.id })) : []
      if (people && s.personLinks) for (const x of people.mentions(book, chapter, v.verse, v.text, places)) found.push({ start: x.start, end: x.end, person: x.person.key })
      if (found.length) m.set(v.verse, found)
    }
    return m
  })
  function nameClick(e: MouseEvent, v: number, name: Mention) {
    clearTimeout(pressTimer)
    e.stopPropagation()
    if (pressed && performance.now() - releasedAt < 700) {
      pressed = false
      return
    }
    pressed = false
    if (name.place) onplace(v, name.place)
    else if (name.person) onperson(v, name.person)
  }

  // Long press: chooses the word under the finger, without the context menu iOS would show.
  let pressTimer: ReturnType<typeof setTimeout> | undefined
  let pressed = false
  let pressX = 0
  let pressY = 0
  let releasedAt = 0
  let fingerX = 0
  let fingerY = 0
  function pointerDown(e: PointerEvent, v: number) {
    // One finger, or the main mouse button: a second finger or a right click doesn't start a press.
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
    // With notes open over the page, verses are for moving the notes, not choosing words behind them.
    if (nav.sheet) return
    pressed = false
    pressX = fingerX = e.clientX
    pressY = fingerY = e.clientY
    clearTimeout(pressTimer)
    pressTimer = setTimeout(() => {
      pressed = true
      const at = hit(pressX, pressY)
      if (!at) return
      const text = textOf(at[0])
      const word: [number, [number, number]] = [at[0], wordAround(text, at[1])]
      onwords(spanBetween(word, word))
      // Still holding, the finger can slide on to take in more words, as on Android.
      follow(word, 0, null, fingerX, fingerY)
    }, 480)
  }
  function pointerUp() {
    clearTimeout(pressTimer)
    releasedAt = performance.now()
  }

  // --- words: where a finger is in the text, the selection drawn over it, and its handles ---

  const textOf = (v: number) => verses.find((x) => x.verse === v)?.text ?? ''

  /** How far a point is from a box, counting distance up or down four times as much as across. */
  function distance(r: DOMRect, x: number, y: number) {
    const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0
    const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0
    return dy * 4 + dx
  }

  /** The verse and character under a point, or the nearest one when it's between lines or verses. */
  function hit(x: number, y: number): [number, number] | null {
    if (!scroller) return null
    // The verse at that height, or the nearest.
    let row: HTMLElement | null = null
    let rowBest = Infinity
    for (const el of scroller.querySelectorAll<HTMLElement>('.verse-row[data-verse]')) {
      const d = distance(el.getBoundingClientRect(), x, y)
      if (d < rowBest) [row, rowBest] = [el, d]
      if (d === 0) break
    }
    if (!row) return null
    let span: HTMLElement | null = null
    let spanBest = Infinity
    for (const el of row.querySelectorAll<HTMLElement>('[data-o]')) {
      for (const r of el.getClientRects()) {
        const d = distance(r, x, y)
        if (d < spanBest) [span, spanBest] = [el, d]
      }
    }
    const node = span?.firstChild
    if (!span || !node || node.nodeType !== Node.TEXT_NODE) return null
    const range = document.createRange()
    const length = node.textContent?.length ?? 0
    let at = 0
    let best = Infinity
    for (let i = 0; i < length; i++) {
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      for (const r of range.getClientRects()) {
        const d = distance(r, x, y)
        if (d < best) [at, best] = [i, d]
      }
      if (best === 0) break
    }
    return [Number(row.dataset.verse), Number(span.dataset.o) + at]
  }

  /** The selected words as ranges of the page's text, one per run, so verse numbers and footnote markers are left out. */
  function wordRanges(span: WordSpan): Range[] {
    const out: Range[] = []
    for (const row of scroller.querySelectorAll<HTMLElement>('.verse-row[data-verse]')) {
      const v = Number(row.dataset.verse)
      const part = within(span, v, textOf(v).length)
      if (!part) continue
      for (const el of row.querySelectorAll<HTMLElement>('[data-o]')) {
        const node = el.firstChild
        if (!node || node.nodeType !== Node.TEXT_NODE) continue
        const o = Number(el.dataset.o)
        const len = node.textContent?.length ?? 0
        const a = Math.max(part[0], o)
        const b = Math.min(part[1], o + len)
        if (b <= a) continue
        const r = document.createRange()
        r.setStart(node, a - o)
        r.setEnd(node, b - o)
        out.push(r)
      }
    }
    return out
  }

  let handles = $state<{ start: { x: number; top: number; bottom: number }; end: { x: number; top: number; bottom: number } } | null>(null)
  /** The selection's tint, a box per line of each run, drawn behind the text. */
  let tints = $state<{ x: number; y: number; w: number; h: number }[]>([])

  /** Draws the selection and places its handles, in the page's own coordinates so they scroll with it. */
  function drawWords() {
    const span = words
    if (!span || !isCurrent || !scroller) {
      handles = null
      tints = []
      return
    }
    // WebKit gives a line break an empty box at the end of the line before; it mustn't place a handle.
    const rects = wordRanges(span).flatMap((r) => [...r.getClientRects()]).filter((r) => r.width > 0)
    const first = rects[0]
    const last = rects[rects.length - 1]
    if (!first || !last) {
      handles = null
      tints = []
      return
    }
    const box = scroller.getBoundingClientRect()
    const toPage = (x: number, y: number) => [x - box.left + scroller.scrollLeft, y - box.top + scroller.scrollTop]
    tints = rects.map((r) => {
      const [x, y] = toPage(r.left, r.top)
      return { x, y, w: r.width, h: r.height }
    })
    const [sx, st] = toPage(first.left, first.top)
    const [, sb] = toPage(first.left, first.bottom)
    const [ex, et] = toPage(last.right, last.top)
    const [, eb] = toPage(last.right, last.bottom)
    handles = { start: { x: sx, top: st, bottom: sb }, end: { x: ex, top: et, bottom: eb } }
  }
  $effect(() => {
    void words
    void verses
    void s
    void isCurrent
    void mentions
    tick().then(drawWords)
  })
  onMount(() => {
    const ro = new ResizeObserver(() => drawWords())
    ro.observe(scroller)
    return () => ro.disconnect()
  })

  /** Dragging a handle moves that end of the selection, word by word; the other end stays, and they can't cross. */
  function dragHandle(e: PointerEvent, which: 'start' | 'end') {
    const span = words
    if (!span) return
    e.stopPropagation()
    e.preventDefault()
    try {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    } catch {
      // A pointer the browser no longer tracks: the window still hears it move.
    }
    const anchor: Word = which === 'start'
      ? [span.endVerse, wordAround(textOf(span.endVerse), span.end - 1)]
      : [span.startVerse, wordAround(textOf(span.startVerse), span.start)]
    // The finger sits below the end handle's knob and above the start's; aim at the line they mark.
    follow(anchor, which === 'end' ? -22 : 22, which, e.clientX, e.clientY)
  }

  type Word = [number, [number, number]]
  let following = false
  let stopFollowing: (() => void) | null = null
  onDestroy(() => stopFollowing?.())
  /**
   * Follows a finger from `anchor` until it lifts, putting the selection's other end at the word under it, once a
   * frame. Near the top or bottom the chapter scrolls, so a selection can run on past the screen. A handle (`which`)
   * stops at the anchor rather than crossing it.
   */
  function follow(anchor: Word, lift: number, which: 'start' | 'end' | null, x: number, y: number) {
    stopFollowing?.()
    following = true
    let frame = 0
    let edge = 0
    // The page scrolls at the edges only once the finger has moved: a word held still near the bottom stays put.
    const fromX = x
    const fromY = y
    let moved = false
    const before = (a: Word, b: Word) => a[0] < b[0] || (a[0] === b[0] && a[1][0] < b[1][0])
    const apply = () => {
      frame = 0
      const at = hit(x, y + lift)
      if (!at) return
      let word: Word = [at[0], wordAround(textOf(at[0]), at[1])]
      if ((which === 'end' && before(word, anchor)) || (which === 'start' && before(anchor, word))) word = anchor
      const next = spanBetween(anchor, word)
      const cur = words
      if (!cur || cur.startVerse !== next.startVerse || cur.start !== next.start || cur.endVerse !== next.endVerse || cur.end !== next.end) onwords(next)
    }
    const scrollAtEdges = () => {
      const box = scroller.getBoundingClientRect()
      const top = box.top + topInset() + 24
      const bottom = box.bottom - 120
      const by = !moved ? 0 : y < top ? -(top - y) : y > bottom ? y - bottom : 0
      if (by) {
        scroller.scrollTop += Math.max(-16, Math.min(16, by / 3))
        apply()
      }
      edge = requestAnimationFrame(scrollAtEdges)
    }
    const move = (m: PointerEvent) => {
      if (!m.isPrimary) return
      x = m.clientX
      y = m.clientY
      moved ||= Math.abs(x - fromX) > 8 || Math.abs(y - fromY) > 8
      if (!frame) frame = requestAnimationFrame(apply)
    }
    const stop = () => {
      following = false
      stopFollowing = null
      releasedAt = performance.now()
      cancelAnimationFrame(frame)
      cancelAnimationFrame(edge)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    const up = (e: PointerEvent) => {
      if (e.isPrimary) stop()
    }
    stopFollowing = stop
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    edge = requestAnimationFrame(scrollAtEdges)
  }
  // While a finger is choosing words the page mustn't scroll under it; only a non-passive listener can stop iOS.
  onMount(() => {
    const block = (e: TouchEvent) => {
      if (following && e.cancelable) e.preventDefault()
    }
    scroller.addEventListener('touchmove', block, { passive: false })
    return () => scroller.removeEventListener('touchmove', block)
  })
  function pointerMove(e: PointerEvent) {
    if (!e.isPrimary) return
    fingerX = e.clientX
    fingerY = e.clientY
    if (Math.abs(e.clientX - pressX) > 8 || Math.abs(e.clientY - pressY) > 8) clearTimeout(pressTimer)
  }
  /** A tap on the page that isn't on a verse; the click a long press ends in can land here too, and is ignored. */
  function blankClick(e: MouseEvent) {
    if ((e.target as Element).closest('.verse, button, a, [role="button"], textarea, input')) return
    if (pressed && performance.now() - releasedAt < 700) {
      pressed = false
      return
    }
    if (words) onblank?.()
  }
  function click(v: number) {
    clearTimeout(pressTimer)
    // The click a long press ends in is ignored; a later one (where iOS dropped that click) isn't.
    if (pressed && performance.now() - releasedAt < 700) {
      pressed = false
      return
    }
    pressed = false
    ontap(v)
  }

  function openReference(r: FoundReference) {
    reader.jumpTo(r.book, r.chapter, r.verseStart || undefined, true, r.verseEnd || undefined)
  }

  // --- position: jumps, the verse at the top, keeping a verse in view above the study sheet ---

  function rowEl(v: number) {
    return scroller?.querySelector<HTMLElement>(`[data-verse="${v}"]`) ?? null
  }

  function scrollToVerse(v: number, smooth: boolean, gap = 12) {
    // The app's own scrolling, even just after a tap, never tucks the bar away.
    touchedAt = -Infinity
    const el = rowEl(v)
    if (!el) return
    // Show the section heading above the verse if there is one, otherwise a little breathing room.
    const prev = el.previousElementSibling as HTMLElement | null
    const anchor = v <= 1 ? null : prev?.classList.contains('heading') ? prev : el
    // The "‹ back" crumb floats over the top of the text; the verse lands below it.
    const crumb = document.querySelector<HTMLElement>('[data-crumb]')
    const clear = crumb ? crumb.offsetHeight + 8 : 0
    const top = anchor ? anchor.offsetTop - topInset() - gap - clear : 0
    scroller.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' })
  }

  function topInset() {
    return parseFloat(getComputedStyle(scroller).paddingTop) || 0
  }

  $effect(() => {
    const t = reader.target
    if (!t || !isCurrent || !loaded || t.book !== book || t.chapter !== chapter) return
    tick().then(() => {
      // A missing verse (omitted in this translation, or past the end): the next one that exists.
      const v = verses.find((x) => x.verse >= t.verse)?.verse ?? verses[verses.length - 1]?.verse ?? 1
      scrollToVerse(v, false)
      reader.consumeTarget(t)
      if (t.flash) {
        const id = ++flashes
        flashing = { from: v, to: Math.max(v, t.through ?? v) }
        setTimeout(() => { if (flashes === id) flashing = null }, 1600)
      }
    })
  })

  $effect(() => {
    const v = reveal
    if (v == null || !isCurrent || !loaded) return
    tick().then(() => {
      const el = rowEl(v)
      if (!el) return
      const box = scroller.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      // The study sheet takes 64% of the screen; the verse must end above its top edge (36% down, less its grabber).
      const limit = box.top + box.height * 0.33
      if (r.top < box.top + topInset() || r.bottom > limit) scrollToVerse(v, true, 8)
    })
  })

  let raf = 0
  let lastTop = 0
  let travel = 0
  // Only the reader's own scrolling (a finger, its momentum, a wheel) tucks the bar, not restoring a place or a jump.
  let touchedAt = -Infinity
  const touched = () => (touchedAt = performance.now())
  function followChrome() {
    const top = scroller.scrollTop
    const dy = top - lastTop
    lastTop = top
    // With notes, a draft or an editor open, the controls stay; scrolls then don't count towards hiding them later.
    if (nav.sheet || draft || editingId != null || words) return void (travel = 0)
    // Travel builds in one direction and resets when it turns, so a wobble doesn't flicker the bar.
    travel = Math.sign(dy) === Math.sign(travel) ? travel + dy : dy
    const nearEnd = scroller.scrollHeight - scroller.clientHeight - top < 40
    if (top < 80 || nearEnd || travel < -8) reader.chromeHidden = false
    else if (travel > 24 && performance.now() - touchedAt < 2000) reader.chromeHidden = true
  }

  function onScroll() {
    // A flick can end without further pointer moves; scrolling must never turn into a long press.
    clearTimeout(pressTimer)
    if (!isCurrent) return
    followChrome()
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      const top = scroller.getBoundingClientRect().top + topInset() + 4
      for (const el of scroller.querySelectorAll<HTMLElement>('[data-verse]')) {
        if (el.getBoundingClientRect().bottom > top) {
          reader.onVisibleVerse(Number(el.dataset.verse))
          break
        }
      }
    })
  }

  const fontSize = $derived(19 * s.textScale * (s.font === 'garamond' ? 1.1 : 1))
  const intro = $derived(chapter === 1 && s.introLink && reader.introBooks.has(book))
</script>

<!-- A tap on the page off the verses lets chosen words go; the toolbar's X does the same for keyboards. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  class="chapter scroll"
  bind:this={scroller}
  onclick={blankClick}
  onscroll={onScroll}
  ontouchstart={touched}
  ontouchmove={touched}
  ontouchend={touched}
  onwheel={touched}
  style:--size="{fontSize}px"
  style:--leading={SPACING[s.spacing].factor}
  style:--margin="{MARGINS[s.margins].px}px"
>
  {#each rows as row, i (row.key)}
    {#if row.kind === 'header'}
      <header class="opening">
        {#if chapter === 1}<div class="book">{getBook(book).name}</div>{/if}
        <div class="numeral reading">{chapter}</div>
        {#if intro}
          <button class="intro pressable" onclick={() => nav.open({ kind: 'study', ref: null, start: 0, end: 0, place: { article: `bk${String(book).padStart(2, '0')}` } })}>
            <BookOpen size={15} strokeWidth={2} /> Introduction
          </button>
        {/if}
      </header>
    {:else if row.kind === 'heading'}
      <h3 class="heading" class:after={row.afterHeading} class:superscription={row.superscription} class:note={row.text.startsWith('[')}>{row.text}</h3>
    {:else if row.kind === 'verse'}
      {@const v = row.verse.verse}
      {@const bar = verseBar(i)}
      {@const fill = fillOf(v)}
      {@const above = joins(i, -1)}
      {@const below = joins(i, 1)}
      <div class="verse-row" class:gap={row.gapAbove} data-verse={v}>
        {#if bar}<span class="bar" class:above={bar.above} class:below={bar.below} style:background={bar.color}></span>{/if}
        <div
          class="verse reading"
          class:poetry={row.verse.poetry}
          class:selected={selection.has(v)}
          class:flash={flashing != null && v >= flashing.from && v <= flashing.to}
          class:join-above={above}
          class:join-below={below}
          style:background={fill === 'select' ? 'var(--select)' : fill != null ? highlightFill(fill) : undefined}
          role="button"
          tabindex="-1"
          aria-pressed={fill === 'select'}
          onpointerdown={(e) => pointerDown(e, v)}
          onpointermove={pointerMove}
          onpointerup={pointerUp}
          onpointercancel={() => clearTimeout(pressTimer)}
          onclick={() => click(v)}
          oncontextmenu={(e) => e.preventDefault()}
        >
          {#each splitVerse(row.verse, row.inner, s.footnoteMarkers ? footnotes.get(v) ?? [] : []) as piece, k}
            {#if k > 0}<h3 class="heading inner">{row.inner[k - 1].text}</h3>{/if}
            <p>{#if k === 0 && s.verseNumbers}<sup class="num">{v}</sup>{' '}{/if}{#each piece as bit}{#if bit.mark}{@const m = bit.mark}<button class="fn" aria-label="Footnote {bit.text}" onpointerdown={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); nav.open({ kind: 'study', ref: { book, chapter }, start: v, end: v, place: { tab: 'footnotes' } }); }}>{bit.text}</button>{:else}{#each segments(bit.text, bit.src, mentions.get(v) ?? []) as g}{#if g.glue}{'\u2060'}{/if}{#if g.name}{@const name = g.name}<span class="place" role="link" tabindex="-1" data-o={g.src} onclick={(e) => nameClick(e, v, name)} onkeydown={() => {}}>{g.text}</span>{:else}<span data-o={g.src}>{g.text}</span>{/if}{/each}{/if}{/each}</p>
          {/each}
        </div>
      </div>
    {:else if row.kind === 'notes'}
      {@const p0 = row.passages[0]}
      <div class="notes">
        <span class="bar above" style:background={barColor(p0)}></span>
        {#each row.passages as p (p.passage.id)}
          <div class="passage">
            {#if p.tags.length}
              <div class="topics">
                {#each p.tags as t (t.id)}
                  <button class="topic pressable" onclick={() => nav.push({ kind: 'topic', tagId: t.id })}>
                    <span class="dot" style:background={tagColor(t.color)}></span>{t.name}
                  </button>
                {/each}
              </div>
            {/if}
            {#if editingId === p.passage.id}
              <NoteEditor
                initial={p.passage.note}
                startText={editingSeed ? seedNoteText(p.passage.note, editingSeed) : p.passage.note}
                highlightLinks={s.noteLinks}
                extraLabel="Topics"
                onextra={() => { editingId = null; editingSeed = null; ontopicsfor(p.passage.verseStart, p.passage.verseEnd, p.passage.id) }}
                draft={draftFor({ book, chapter, start: p.passage.verseStart, end: p.passage.verseEnd, passageId: p.passage.id })}
                oncancel={() => { editingId = null; editingSeed = null }}
                onsave={(t) => { editingId = null; editingSeed = null; db.updateNote(p.passage.id, t) }}
              />
            {:else}
              <!-- Tapping a passage's notes edits the note right here. -->
              <div class="note-text" role="button" tabindex="0" aria-label={p.passage.note.trim() ? undefined : 'Add a note'} onclick={() => { editingSeed = null; editingId = p.passage.id }} onkeydown={() => {}}>
                {#if p.passage.note.trim()}<LinkedNote text={p.passage.note} links={s.noteLinks} onopen={openReference} />{/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {:else if row.kind === 'draft'}
      <div class="notes draft">
        <span class="bar above" style:background="var(--separator-opaque)"></span>
        <NoteEditor
          initial=""
          startText={draftRange?.seed ? seedNoteText('', draftRange.seed) : ''}
          highlightLinks={s.noteLinks}
          extraLabel="Topics"
          onextra={() => { ondraftdone(); ontopicsfor(row.start, row.end) }}
          draft={draftFor({ book, chapter, start: row.start, end: row.end })}
          oncancel={ondraftdone}
          onsave={(t) => { ondraftdone(); db.addNote(book, chapter, row.start, row.end, t) }}
        />
      </div>
    {/if}
  {/each}
  <div class="end"></div>
  {#each tints as r}<span class="tint" style:left="{r.x}px" style:top="{r.y}px" style:width="{r.w}px" style:height="{r.h}px"></span>{/each}
  {#if handles}
    <!-- iOS's selection handles: a knob above the start, one below the end, each a large target to drag. -->
    <div class="handle start" style:left="{handles.start.x}px" style:top="{handles.start.top}px" style:height="{handles.start.bottom - handles.start.top}px" onpointerdown={(e) => dragHandle(e, 'start')} aria-hidden="true"></div>
    <div class="handle end" style:left="{handles.end.x}px" style:top="{handles.end.top}px" style:height="{handles.end.bottom - handles.end.top}px" onpointerdown={(e) => dragHandle(e, 'end')} aria-hidden="true"></div>
  {/if}
</div>

<style>
  .chapter {
    position: absolute;
    inset: 0;
    /* A handle's wide touch target near the right edge mustn't make the page scroll sideways. */
    overflow-x: hidden;
    padding-top: calc(var(--safe-top) + 52px);
    /* Room above the keyboard too, so a note written in place can scroll clear of it. */
    padding-bottom: calc(var(--safe-bottom) + 120px + var(--kb, 0px) + var(--study-pad, 0px));
    background: var(--bg);
  }
  .opening {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 28px var(--margin) 14px;
  }
  .book {
    font: 600 13px/18px var(--font-ui);
    letter-spacing: 0.2em;
    text-transform: uppercase;
    color: var(--label-2);
    margin-bottom: 6px;
  }
  .numeral { font-size: 52px; line-height: 1.05; color: var(--tint); font-weight: 400; }
  .intro {
    margin-top: 10px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    border-radius: 999px;
    border: 1px solid var(--separator);
    font: var(--t-subhead);
    color: var(--label-2);
  }
  .heading {
    margin: 22px calc(var(--margin) + 6px) 6px;
    font: 600 calc(var(--size) * 0.84) / 1.3 var(--font-ui);
    color: var(--tint);
  }
  .heading.after { margin-top: 2px; }
  .heading.superscription, .heading.note {
    font: italic 400 calc(var(--size) * 0.8) / 1.4 var(--font-reading);
    color: var(--label-2);
  }
  .heading.inner { margin: 14px 0 4px; }
  .verse-row { position: relative; padding: 0 var(--margin); }
  .verse-row.gap { padding-top: 12px; }
  .verse {
    position: relative;
    margin: 0 -6px;
    padding: 1px 6px;
    border-radius: 10px;
    font-size: var(--size);
    line-height: var(--leading);
    color: var(--label);
    transition: background 0.9s;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .verse.selected { transition: background 0.15s; }
  .verse.flash { background: var(--flash) !important; transition: background 0.15s; }
  .verse.join-above { border-top-left-radius: 0; border-top-right-radius: 0; }
  .verse.join-below { border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
  .verse p { margin: 0; }
  /* Poetry sits on the same edge as prose; a long line wraps with a hanging indent, as in a printed Bible. */
  .verse.poetry p { white-space: pre-line; padding-left: 1.2em; text-indent: -1.2em; }
  .num {
    font: 500 0.6em/1 var(--font-ui);
    color: var(--label-2);
    vertical-align: 0.42em;
    font-variant-numeric: tabular-nums;
  }
  .fn {
    font: 500 0.6em/1 var(--font-ui);
    color: var(--tint);
    vertical-align: 0.42em;
    padding: 0 1px;
  }
  .bar {
    position: absolute;
    left: calc(var(--margin) - 14px);
    width: 3px;
    top: 4px;
    bottom: 4px;
    border-radius: 2px;
  }
  .verse-row.gap .bar.above { top: 0; }
  .bar.above { top: 0; border-top-left-radius: 0; border-top-right-radius: 0; }
  .bar.below { bottom: 0; border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
  .notes { position: relative; padding: 4px var(--margin) 14px; }
  .notes .bar { bottom: 14px; border-radius: 0 0 2px 2px; }
  .passage { padding: 4px 0; }
  .topics { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-bottom: 2px; }
  .topic { display: inline-flex; align-items: center; gap: 6px; font: 500 14px/20px var(--font-ui); color: var(--label-2); padding: 2px 0; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  .note-text { font: var(--t-subhead); line-height: 21px; color: var(--label-2); min-height: 6px; }
  .end { height: 40px; }
  /* Names of places and people: a quiet dotted line, in the accent colour. */
  .place {
    text-decoration: underline dotted color-mix(in srgb, var(--tint) 75%, transparent);
    text-decoration-thickness: 1.5px;
    text-underline-offset: 0.2em;
    cursor: pointer;
  }
  /* Laid over the words, as iOS's own selection is: faint enough that the text reads through it. */
  .tint {
    position: absolute;
    z-index: 2;
    pointer-events: none;
    border-radius: 3px;
    background: color-mix(in srgb, var(--tint) 24%, transparent);
  }
  .handle {
    position: absolute;
    width: 2px;
    margin-left: -1px;
    background: var(--tint);
    z-index: 3;
    touch-action: none;
  }
  .handle::before {
    content: '';
    position: absolute;
    left: -5px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--tint);
  }
  .handle.start::before { top: -11px; }
  .handle.end::before { bottom: -11px; }
  /* A finger-sized target around the knob. */
  .handle::after { content: ''; position: absolute; left: -21px; width: 44px; height: 44px; }
  .handle.start::after { top: -30px; }
  .handle.end::after { bottom: -30px; }
</style>
