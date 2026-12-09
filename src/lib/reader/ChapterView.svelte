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
    const pieces: { text: string; mark?: VerseMark }[][] = []
    for (let i = 0; i < bounds.length - 1; i++) {
      const [a, b] = [bounds[i], Math.max(bounds[i + 1], bounds[i])]
      const raw = verse.text.slice(a, b)
      const lead = raw.length - raw.trimStart().length
      const part = raw.trim()
      const here = footnotes.filter((m) => (i === 0 ? m.offset <= b : m.offset > a && m.offset <= b)).sort((x, y) => x.offset - y.offset)
      const out: { text: string; mark?: VerseMark }[] = []
      let at = 0
      for (const m of here) {
        const cut = Math.min(Math.max(m.offset - a - lead, at), part.length)
        out.push({ text: glueDashes(part.slice(at, cut)) })
        out.push({ text: m.label || '*', mark: m })
        at = cut
      }
      out.push({ text: glueDashes(part.slice(at)) })
      pieces.push(out)
    }
    return pieces
  }

  /** Keeps an em dash on the line of the word before it; left alone, a line can break before it and strand it. */
  export function glueDashes(s: string) {
    return s.replace(/(?<=\S)—/g, '⁠—')
  }
</script>

<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { db, onChange } from '../db/client.svelte'
  import { settings, highlightFill, tagColor, SPACING, MARGINS } from '../settings.svelte'
  import { reader } from '../reader.svelte'
  import { nav } from '../nav.svelte'
  import { getBook } from '../data/books'
  import { BookOpen } from '@lucide/svelte'
  import NoteEditor from '../ui/NoteEditor.svelte'
  import LinkedNote from '../ui/LinkedNote.svelte'
  import type { FoundReference } from '../types'

  let {
    translationId,
    book,
    chapter,
    isCurrent,
    selection,
    reveal = null,
    draft = null,
    ontap,
    onlongpress,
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
    /** Verses a new note is being written on, in place. */
    draft?: [number, number] | null
    ontap: (v: number) => void
    onlongpress: (v: number) => void
    ondraftdone: () => void
    ontopicsfor: (start: number, end: number, passageId?: number) => void
  } = $props()

  let verses = $state<Verse[]>([])
  let headings = $state<Heading[]>([])
  let highlights = $state(new Map<number, number>())
  let passages = $state<PassageWithTags[]>([])
  let footnotes = $state(new Map<number, VerseMark[]>())
  let loaded = $state(false)
  let editingId = $state<number | null>(null)
  let flashVerse = $state<number | null>(null)
  let scroller: HTMLDivElement

  async function loadText() {
    const [v, h] = await Promise.all([db.chapter(translationId, book, chapter), db.headings(translationId, book, chapter)])
    verses = v
    headings = h
    loaded = true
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
    if (!draft) return null
    const around = passages.filter((p) => p.passage.verseStart <= draft[0] && p.passage.verseEnd >= draft[1])
    return passages.find((p) => p.passage.verseStart === draft[0] && p.passage.verseEnd === draft[1]) ?? (around.length === 1 ? around[0] : null)
  })
  const draftRange = $derived(draft && !matched ? draft : null)
  $effect(() => {
    if (!draft || !matched) return
    const exact = matched.passage.verseStart === draft[0] && matched.passage.verseEnd === draft[1]
    // Inside a wider passage, the sheet offers the choice: that passage's note, or one on these verses alone.
    if (exact) editingId = matched.passage.id
    else untrack(() => nav.open({ kind: 'annotate', book, chapter, start: draft![0], end: draft![1], focusNote: true }))
    ondraftdone()
  })

  const s = $derived(settings.value)
  const rows = $derived(buildRows(verses, headings, passages, s.headings, s.marginNotes, draftRange))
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
    if (draftRange && v >= draftRange[0] && v <= draftRange[1]) {
      return {
        color: 'var(--separator-opaque)',
        above: prev?.kind === 'verse' && prev.verse.verse >= draftRange[0],
        below: (next?.kind === 'verse' && next.verse.verse <= draftRange[1]) || next?.kind === 'draft',
      }
    }
    return null
  }

  // Long press: selects a range without the context menu iOS would show.
  let pressTimer: ReturnType<typeof setTimeout> | undefined
  let pressed = false
  let pressX = 0
  let pressY = 0
  function pointerDown(e: PointerEvent, v: number) {
    pressed = false
    pressX = e.clientX
    pressY = e.clientY
    clearTimeout(pressTimer)
    pressTimer = setTimeout(() => {
      pressed = true
      onlongpress(v)
    }, 480)
  }
  function pointerMove(e: PointerEvent) {
    if (Math.abs(e.clientX - pressX) > 8 || Math.abs(e.clientY - pressY) > 8) clearTimeout(pressTimer)
  }
  function click(v: number) {
    clearTimeout(pressTimer)
    if (pressed) return
    ontap(v)
  }

  function openReference(r: FoundReference) {
    reader.jumpTo(r.book, r.chapter, r.verseStart || undefined)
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
    const top = anchor ? anchor.offsetTop - topInset() - gap : 0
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
        flashVerse = v
        setTimeout(() => (flashVerse = null), 1600)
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
    if (nav.sheet || draft || editingId != null) return void (travel = 0)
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

<div
  class="chapter scroll"
  bind:this={scroller}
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
          class:flash={flashVerse === v}
          class:join-above={above}
          class:join-below={below}
          style:background={fill === 'select' ? 'var(--select)' : fill != null ? highlightFill(fill) : undefined}
          role="button"
          tabindex="-1"
          aria-pressed={fill === 'select'}
          onpointerdown={(e) => pointerDown(e, v)}
          onpointermove={pointerMove}
          onpointerup={() => clearTimeout(pressTimer)}
          onpointercancel={() => clearTimeout(pressTimer)}
          onclick={() => click(v)}
          oncontextmenu={(e) => e.preventDefault()}
        >
          {#each splitVerse(row.verse, row.inner, s.footnoteMarkers ? footnotes.get(v) ?? [] : []) as piece, k}
            {#if k > 0}<h3 class="heading inner">{row.inner[k - 1].text}</h3>{/if}
            <p>{#if k === 0 && s.verseNumbers}<sup class="num">{v}</sup>{' '}{/if}{#each piece as bit}{#if bit.mark}{@const m = bit.mark}<button class="fn" aria-label="Footnote {bit.text}" onpointerdown={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); nav.open({ kind: 'study', ref: { book, chapter }, start: v, end: v, place: { tab: 'footnotes' } }); }}>{bit.text}</button>{:else}{bit.text}{/if}{/each}</p>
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
                highlightLinks={s.noteLinks}
                extraLabel="Topics"
                onextra={() => { editingId = null; ontopicsfor(p.passage.verseStart, p.passage.verseEnd, p.passage.id) }}
                oncancel={() => (editingId = null)}
                onsave={(t) => { editingId = null; db.updateNote(p.passage.id, t) }}
              />
            {:else}
              <!-- Tapping a passage's notes edits the note right here. -->
              <div class="note-text" role="button" tabindex="0" aria-label={p.passage.note.trim() ? undefined : 'Add a note'} onclick={() => (editingId = p.passage.id)} onkeydown={() => {}}>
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
          highlightLinks={s.noteLinks}
          extraLabel="Topics"
          onextra={() => { ondraftdone(); ontopicsfor(row.start, row.end) }}
          oncancel={ondraftdone}
          onsave={(t) => { ondraftdone(); db.addNote(book, chapter, row.start, row.end, t) }}
        />
      </div>
    {/if}
  {/each}
  <div class="end"></div>
</div>

<style>
  .chapter {
    position: absolute;
    inset: 0;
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
</style>
