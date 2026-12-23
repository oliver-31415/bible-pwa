<script lang="ts">
  import { untrack } from 'svelte'
  // The reading screen: a translucent bar (Romans 8 ⌄ · NIV ⌄ · search · notes · more), chapters that swipe
  // sideways like pages, and a floating capsule at the bottom that becomes the selection toolbar while verses are
  // selected. Everything else opens as a sheet or a pushed screen.
  import { ChevronDown, ChevronLeft, ChevronRight, Search, NotebookPen, Ellipsis, Map, FileText, Type, Settings2, X, Highlighter, Network, BookOpenText, ArrowLeftRight, Copy, Share, PencilLine, Eraser, Languages, TextSearch } from '@lucide/svelte'
  import { reader } from '../reader.svelte'
  import { nav } from '../nav.svelte'
  import { settings, HIGHLIGHTS } from '../settings.svelte'
  import { db } from '../db/client.svelte'
  import { shortLabel, shareText } from '../labels'
  import Menu from '../ui/Menu.svelte'
  import { primeKeyboard } from '../keyboard'
  import ChapterView from './ChapterView.svelte'
  import type { ChapterRef } from '../types'
  import { within, type WordSpan } from '../original/match'
  import { reference } from '../labels'

  let { reveal = null, draft = $bindable(null), selection = $bindable(new Set<number>()) }: {
    reveal?: { book: number; chapter: number; verse: number } | null
    draft?: { start: number; end: number; seed?: string } | null
    selection?: Set<number>
  } = $props()

  const t = $derived(reader.translation)
  const chapters = $derived(reader.chapters)
  const index = $derived(Math.max(0, chapters.findIndex((c) => c.book === reader.current.book && c.chapter === reader.current.chapter)))
  const current = $derived(chapters[index] ?? reader.current)
  // Screens pushed from the reader say "‹ Romans 8".
  $effect(() => {
    const label = shortLabel(current.book, current.chapter)
    untrack(() => (nav.titles[0] = label))
  })

  // When a jump goes to another chapter, move there; the chapter view then scrolls to the verse.
  $effect(() => {
    const target = reader.target
    if (!target || !chapters.length) return
    const i = chapters.findIndex((c) => c.book === target.book && c.chapter === target.chapter)
    if (i < 0) {
      // This translation lacks that chapter: go to the nearest one and drop the jump.
      const near = chapters.find((c) => c.book >= target.book) ?? chapters[0]
      reader.consumeTarget({ ...target, book: near.book, chapter: near.chapter, verse: 1 })
      return
    }
    if (chapters[i] !== current) {
      selection = new Set()
      // A jump elsewhere (a link in a note on the page) leaves notes open on the old chapter behind; they close.
      const open = untrack(() => nav.sheet)
      if (open?.kind === 'study' && open.ref && (open.ref.book !== chapters[i].book || open.ref.chapter !== chapters[i].chapter)) nav.close()
      reader.onChapterShown(chapters[i])
    }
  })

  // --- the sideways pager ---
  let width = $state(400)
  let dx = $state(0)
  let animating = $state(false)
  let tracking: { x: number; y: number; t: number; horizontal: boolean | null } | null = null

  function down(e: PointerEvent) {
    if (animating || (e.pointerType === 'mouse' && e.button !== 0)) return
    tracking = { x: e.clientX, y: e.clientY, t: e.timeStamp, horizontal: null }
  }
  function move(e: PointerEvent) {
    if (!tracking) return
    const mx = e.clientX - tracking.x
    const my = e.clientY - tracking.y
    if (tracking.horizontal == null) {
      if (Math.abs(mx) < 10 && Math.abs(my) < 10) return
      tracking.horizontal = Math.abs(mx) > Math.abs(my) * 1.2
      if (!tracking.horizontal) {
        tracking = null
        return
      }
    }
    // Resist past the first and last chapter.
    const edge = (mx > 0 && index === 0) || (mx < 0 && index === chapters.length - 1)
    dx = edge ? mx / 4 : mx
  }
  function up(e: PointerEvent) {
    if (!tracking?.horizontal) {
      tracking = null
      return
    }
    const v = (e.clientX - tracking.x) / Math.max(1, e.timeStamp - tracking.t)
    tracking = null
    const go = dx < -width * 0.25 || v < -0.5 ? 1 : dx > width * 0.25 || v > 0.5 ? -1 : 0
    turn(go)
  }

  function turn(dir: number) {
    if (animating && dir !== 0) return
    const next = index + dir
    if (dir === 0 || next < 0 || next >= chapters.length) {
      animating = true
      dx = 0
      setTimeout(() => (animating = false), 300)
      return
    }
    animating = true
    dx = -dir * width
    setTimeout(() => {
      animating = false
      dx = 0
      selection = new Set()
      draft = null
      // Notes open on this chapter turn the page too, to the new chapter's first verse.
      const open = nav.sheet
      if (open?.kind === 'study' && open.ref?.book === current.book && open.ref.chapter === current.chapter) {
        nav.studyVerse = null
        Object.assign(open, { ref: { book: chapters[next].book, chapter: chapters[next].chapter }, start: 1, end: 1, place: { tab: open.place?.tab } })
      }
      reader.onChapterShown(chapters[next])
    }, 300)
  }

  const pages = $derived(
    [-1, 0, 1].map((o) => ({ o, ref: chapters[index + o] as ChapterRef | undefined })).filter((p) => p.ref),
  )

  /** The breadcrumb: back to the sheet left behind (study notes or an original word's Every-use list), or the atlas. */
  function backToStudy() {
    const last = nav.trail[nav.trail.length - 1]
    if (!last) {
      if (nav.back) nav.push(nav.back.screen)
      return
    }
    nav.trail = nav.trail.slice(0, -1)
    if (last.kind === 'study' && last.ref) reader.jumpTo(last.ref.book, last.ref.chapter, last.place?.verse ?? last.start, false)
    nav.open(last)
  }

  const crumb = $derived.by(() => {
    const last = nav.trail[nav.trail.length - 1]
    if (!last) return nav.back ? { text: nav.back.label, font: null, lang: undefined } : null
    if (last.kind === 'original' && last.uses) {
      const hebrew = last.uses.strongs[0]?.startsWith('H')
      return { text: last.uses.lemma, font: hebrew ? "'Ezra SIL', serif" : "'Gentium Plus', serif", lang: hebrew ? 'he' : 'el' }
    }
    return { text: 'Study notes', font: null, lang: undefined }
  })

  // A note seeded from a sheet (e.g. "Add to note" in the word card) opens once its chapter is showing.
  $effect(() => {
    const pending = nav.noteDraft
    if (!pending) return
    if (current.book !== pending.book || current.chapter !== pending.chapter) return
    untrack(() => {
      words = null
      selection = new Set()
      draft = { start: pending.start, end: pending.end, seed: pending.seed }
      nav.noteDraft = null
    })
  })

  // --- words chosen by pressing and holding, on the chapter and translation they're in ---
  let words = $state<{ translation: number; book: number; chapter: number; span: WordSpan } | null>(null)
  $effect(() => {
    // Turning the page, switching Bible or jumping elsewhere lets them go: their offsets are into that text.
    const w = words
    if (w && (w.book !== current.book || w.chapter !== current.chapter || w.translation !== t?.id)) words = null
  })
  $effect(() => {
    // A jump within the same chapter (a verse picked from every use of a word) lets them go too.
    if (reader.target) untrack(() => (words = null))
  })
  function chooseWords(span: WordSpan | null) {
    words = span && t ? { translation: t.id, book: current.book, chapter: current.chapter, span } : null
    if (span) {
      selection = new Set()
      palette = false
      // The finger that chose them is still down: it mustn't go on to turn the page.
      tracking = null
      if (dx !== 0) turn(0)
    }
  }
  // The chosen words' text, read ahead so Share and Search run in the tap itself, as iOS needs.
  let quote = $state<{ text: string; ref: string } | null>(null)
  $effect(() => {
    const w = words
    quote = null
    if (w) quoted().then((q) => { if (words === w) quote = q })
  })

  // Anything open on the page keeps the controls showing.
  const tucked = $derived(reader.chromeHidden && selection.size === 0 && !draft && !nav.sheet && !words)
  /** The words as the translation has them, with their reference. */
  async function quoted() {
    const w = words
    if (!w || !t) return { text: '', ref: '' }
    const verses = await db.range(t.id, w.book, w.chapter, w.span.startVerse, w.span.endVerse)
    const text = verses
      .map((v) => {
        const part = within(w.span, v.verse, v.text.length)
        return part ? v.text.slice(part[0], part[1]) : null
      })
      .filter((x) => x != null)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    return { text, ref: reference(w.book, w.chapter, w.span.startVerse, w.span.endVerse) }
  }
  async function copyWords() {
    const q = (quote ? Promise.resolve(quote) : quoted()).then(({ text, ref }) => `“${text}” (${ref} ${t?.abbreviation ?? ''})`)
    try {
      if (typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': q.then((x) => new Blob([x], { type: 'text/plain' })) })])
      } else await navigator.clipboard.writeText(await q)
      words = null
      nav.say('Copied')
    } catch {
      nav.say('Couldn’t copy')
    }
  }
  async function searchWords() {
    primeKeyboard()
    const { text } = quote ?? (await quoted())
    words = null
    nav.push({ kind: 'search', query: text })
  }
  async function shareWords() {
    const { text, ref } = quote ?? (await quoted())
    try {
      await navigator.share({ text: `“${text}” (${ref} ${t?.abbreviation ?? ''})` })
      words = null
    } catch {
      // Cancelled, or no share sheet.
    }
  }
  function originalOfWords() {
    const w = words
    if (!w) return
    nav.open({ kind: 'original', book: w.book, chapter: w.chapter, span: w.span })
  }
  /** A place name tapped: the map, unless something is chosen, when it acts like any other tap on its verse. */
  function placeTapped(v: number, id: string) {
    if (words) return void (words = null)
    if (selection.size) return tap(v)
    nav.push({ kind: 'atlas', place: id })
  }
  /** Someone's name tapped: their place in their family. */
  function personTapped(v: number, key: string) {
    if (words) return void (words = null)
    if (selection.size) return tap(v)
    nav.push({ kind: 'family', person: key })
  }
  // Narrow phones lose Copy from the verse toolbar when everything else is there; the share sheet still copies.
  let screenWidth = $state(window.innerWidth)

  // --- selection ---
  const start = $derived(selection.size ? Math.min(...selection) : 0)
  const end = $derived(selection.size ? Math.max(...selection) : 0)
  let chapterVerses = $state<number[]>([])
  $effect(() => {
    if (t) db.verseNumbers(t.id, current.book, current.chapter).then((v) => (chapterVerses = v))
  })
  // Notes and topics need one unbroken range.
  const contiguous = $derived(selection.size > 0 && chapterVerses.filter((v) => v >= start && v <= end).every((v) => selection.has(v)))
  let palette = $state(false)

  function tap(v: number) {
    // With words chosen, a tap anywhere lets them go.
    if (words) return void (words = null)
    // With the study sheet open on this chapter, a tap moves the notes to that verse instead.
    const open = nav.sheet
    if (open?.kind === 'study' && open.ref?.book === current.book && open.ref.chapter === current.chapter) {
      nav.studyVerse = v
      if (selection.size) selection = new Set([v])
      return
    }
    const next = new Set(selection)
    if (next.has(v)) next.delete(v)
    else next.add(v)
    selection = next
    palette = false
  }

  async function highlight(color: number | null) {
    palette = false
    await db.setHighlight(current.book, current.chapter, [...selection], color)
    selection = new Set()
  }
  async function selectedText() {
    if (!t) return ''
    const verses = (await db.chapter(t.id, current.book, current.chapter)).filter((v) => selection.has(v.verse))
    return shareText(current.book, current.chapter, verses, t.abbreviation)
  }
  // The clipboard write starts inside the tap, with the text to follow: iOS refuses a write made after awaiting the
  // database, because the tap no longer counts.
  async function copy() {
    const text = selectedText()
    try {
      if (typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })])
      } else await navigator.clipboard.writeText(await text)
      selection = new Set()
      nav.say('Copied')
    } catch {
      nav.say('Couldn’t copy')
    }
  }
  async function share() {
    const text = await selectedText()
    try {
      await navigator.share({ text })
    } catch {
      // Cancelled, or no share sheet: nothing to do.
    }
  }
  function annotate() {
    if (!contiguous) return
    primeKeyboard()
    // With notes in the text, the note is written right under the verses; otherwise in the sheet.
    if (settings.value.marginNotes) draft = { start, end }
    else nav.open({ kind: 'annotate', book: current.book, chapter: current.chapter, start, end, focusNote: true })
    selection = new Set()
  }

  // Kept short: the atlas (opening on the chapter's places when it has any), the study Bible's articles, reading
  // options and settings. Showing your notes and the introduction link are in Reading.
  const moreItems = $derived([
    { label: 'Maps', icon: Map, run: () => nav.push({ kind: 'atlas', book: current.book, chapter: current.chapter }) },
    { label: 'Family Trees', icon: Network, run: () => nav.push({ kind: 'people', book: current.book, chapter: current.chapter }) },
    ...(reader.hasArticles ? [{ label: 'Articles', icon: FileText, run: () => nav.open({ kind: 'study', ref: null, start: 0, end: 0, place: { article: '@articles' } }) }] : []),
    { label: 'Reading', icon: Type, run: () => nav.open({ kind: 'reading' }) },
    { label: 'Settings', icon: Settings2, run: () => nav.push({ kind: 'settings' }) },
  ])

  const translationItems = $derived(
    (reader.translations ?? []).map((x) => ({ label: x.abbreviation, detail: x.name, checked: x.id === t?.id, run: () => reader.selectTranslation(x.id) })),
  )
</script>

<svelte:window onresize={() => (screenWidth = window.innerWidth)} onpointermove={move} onpointerup={up} onpointercancel={() => { if (tracking?.horizontal) turn(0); tracking = null }} />

<!-- With the study sheet open on verses, the last ones can still scroll up above it. -->
<div class="reader" bind:clientWidth={width} style:--study-pad={nav.sheet?.kind === 'study' && nav.sheet.ref && !nav.sheet.place?.article ? '64vh' : '0px'}>
  <div class="strip" class:animating style:transform="translateX({dx}px)" onpointerdown={down}>
    <!-- Keyed by translation too, so switching Bible reloads the chapter in the new one. -->
    {#each pages as p (`${t?.id}:${p.ref!.book}:${p.ref!.chapter}`)}
      <div class="page" data-current={p.o === 0} style:transform="translateX({p.o * 100}%)">
        {#if t}
          <ChapterView
            translationId={t.id}
            book={p.ref!.book}
            chapter={p.ref!.chapter}
            isCurrent={p.o === 0}
            selection={p.o === 0 ? selection : new Set()}
            reveal={p.o === 0 && reveal && reveal.book === p.ref!.book && reveal.chapter === p.ref!.chapter ? reveal.verse : null}
            draft={p.o === 0 ? draft : null}
            words={p.o === 0 && words && words.book === p.ref!.book && words.chapter === p.ref!.chapter ? words.span : null}
            ontap={tap}
            onwords={chooseWords}
            onplace={placeTapped}
            onperson={personTapped}
            onblank={() => (words = null)}
            ondraftdone={() => (draft = null)}
            ontopicsfor={(s, e, passageId) => nav.open({ kind: 'annotate', book: current.book, chapter: current.chapter, start: s, end: e, passageId })}
          />
        {/if}
      </div>
    {/each}
  </div>

  <header class="bar" class:tucked>
    <button class="title pressable" onclick={() => nav.open({ kind: 'navigator' })} aria-label="{shortLabel(current.book, current.chapter)}, choose book and chapter">
      {shortLabel(current.book, current.chapter)}<ChevronDown size={18} strokeWidth={2.6} />
    </button>
    <span class="spacer"></span>
    {#if (reader.translations?.length ?? 0) > 1}
      <Menu items={translationItems} label="{t?.abbreviation}, change translation">
        <span class="abbr">{t?.abbreviation}<ChevronDown size={14} strokeWidth={2.8} /></span>
      </Menu>
    {/if}
    <button class="icon pressable" aria-label="Search" onclick={() => { primeKeyboard(); nav.push({ kind: 'search' }) }}><Search size={22} strokeWidth={2} /></button>
    <button class="icon pressable" aria-label="Notes and topics" onclick={() => nav.push({ kind: 'library' })}><NotebookPen size={22} strokeWidth={2} /></button>
    <Menu items={moreItems} label="More"><Ellipsis size={24} strokeWidth={2} /></Menu>
  </header>

  {#if crumb && !nav.sheet}
    <!-- After following a link out of a sheet: back to it as it was, like iOS's "‹ App" return. -->
    <button class="crumb pressable" data-crumb onclick={backToStudy}>
      <ChevronLeft size={17} strokeWidth={2.6} />{#if crumb.font}<span class="crumb-word" style:font-family={crumb.font} lang={crumb.lang}>{crumb.text}</span>{:else}{crumb.text}{/if}
    </button>
  {/if}

  <div class="dock">
    {#if words}
      <div class="capsule tools">
        <button class="pressable" aria-label="Let go of the words" onclick={() => (words = null)}><X size={21} strokeWidth={2.2} /></button>
        <button class="pressable" aria-label="Copy" onclick={copyWords}><Copy size={20} strokeWidth={2} /></button>
        <button class="pressable" aria-label="Search for these words" onclick={searchWords}><TextSearch size={21} strokeWidth={2} /></button>
        <button class="pressable" aria-label="Share" onclick={shareWords}><Share size={20} strokeWidth={2} /></button>
      </div>
      <button class="fab pressable" aria-label="Original words" onclick={originalOfWords}><Languages size={22} strokeWidth={2.2} /></button>
    {:else if selection.size === 0}
      <div class="capsule chapter" class:compact={tucked}>
        <button class="pressable" aria-label="Previous chapter" disabled={index === 0} onclick={() => turn(-1)}><ChevronLeft size={22} strokeWidth={2.2} /></button>
        <button class="label pressable" onclick={() => nav.open({ kind: 'navigator' })}>{shortLabel(current.book, current.chapter)}</button>
        <button class="pressable" aria-label="Next chapter" disabled={index >= chapters.length - 1} onclick={() => turn(1)}><ChevronRight size={22} strokeWidth={2.2} /></button>
      </div>
    {:else if palette}
      <div class="capsule tools">
        <button class="pressable" aria-label="Back" onclick={() => (palette = false)}><X size={21} strokeWidth={2.2} /></button>
        {#each HIGHLIGHTS as h}
          <button class="swatch pressable" aria-label="Highlight {h.name}" style:--c="#{(h.argb >>> 0).toString(16).slice(2)}" onclick={() => highlight(h.argb)}></button>
        {/each}
        <button class="pressable" aria-label="Remove highlight" onclick={() => highlight(null)}><Eraser size={21} strokeWidth={2} /></button>
      </div>
    {:else}
      <div class="capsule tools">
        <button class="pressable" aria-label="Clear selection ({selection.size})" onclick={() => (selection = new Set())}><X size={21} strokeWidth={2.2} /></button>
        <button class="pressable" aria-label="Highlight" onclick={() => (palette = true)}><Highlighter size={21} strokeWidth={2} /></button>
        {#if reader.hasStudy && settings.value.studyButton}
          <button class="pressable" aria-label="Study notes" onclick={() => nav.open({ kind: 'study', ref: current, start, end })}><BookOpenText size={21} strokeWidth={2} /></button>
        {/if}
        <button class="pressable" aria-label="Compare translations" disabled={!contiguous} onclick={() => nav.open({ kind: 'compare', ...current, start, end })}><ArrowLeftRight size={21} strokeWidth={2} /></button>
        <button class="pressable" aria-label="Original text" disabled={!contiguous} onclick={() => { nav.open({ kind: 'original', book: current.book, chapter: current.chapter, span: { startVerse: start, start: 0, endVerse: end, end: Number.MAX_SAFE_INTEGER } }); selection = new Set() }}><Languages size={21} strokeWidth={2} /></button>
        {#if !(reader.hasStudy && settings.value.studyButton) || screenWidth >= 400}
          <button class="pressable" aria-label="Copy" onclick={copy}><Copy size={20} strokeWidth={2} /></button>
        {/if}
        <button class="pressable" aria-label="Share" onclick={share}><Share size={20} strokeWidth={2} /></button>
      </div>
      <button class="fab pressable" class:off={!contiguous} aria-disabled={!contiguous} aria-label="Write a note" onclick={annotate}><PencilLine size={22} strokeWidth={2.2} /></button>
    {/if}
  </div>
</div>

<style>
  .reader { position: absolute; inset: 0; overflow: hidden; background: var(--bg); }
  .strip { position: absolute; inset: 0; touch-action: pan-y; will-change: transform; }
  .strip.animating { transition: transform 0.3s var(--ease-ios); }
  .page { position: absolute; inset: 0; }
  .bar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: var(--safe-top) 6px 0 16px;
    height: calc(var(--safe-top) + 48px);
    background: var(--bar);
    -webkit-backdrop-filter: saturate(180%) blur(20px);
    backdrop-filter: saturate(180%) blur(20px);
    box-shadow: 0 0.5px 0 var(--separator);
  }
  .title { display: flex; align-items: center; gap: 3px; font: 700 21px/26px var(--font-ui); letter-spacing: -0.01em; min-height: 44px; }
  .title :global(svg) { color: var(--label-2); }
  .spacer { flex: 1; }
  .abbr { display: inline-flex; align-items: center; gap: 2px; font: 600 15px/20px var(--font-ui); color: var(--label-2); padding: 0 6px; }
  .crumb {
    position: absolute;
    z-index: 5;
    top: calc(var(--safe-top) + 56px);
    left: 12px;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 6px 12px 6px 6px;
    border-radius: 16px;
    background: color-mix(in srgb, var(--bg-elevated) 94%, transparent);
    -webkit-backdrop-filter: blur(20px);
    backdrop-filter: blur(20px);
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.12), 0 0 0 0.5px var(--separator);
    color: var(--tint);
    font: 600 14px/18px var(--font-ui);
    animation: rise 0.3s var(--ease-ios);
  }
  .crumb-word { font-size: 16px; line-height: 20px; font-weight: 400; }
  .icon { display: grid; place-items: center; width: 44px; height: 44px; color: var(--tint); }
  .dock {
    position: absolute;
    z-index: 6;
    left: 0;
    right: 0;
    bottom: calc(var(--safe-bottom) + 14px);
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 10px;
    pointer-events: none;
    transition: opacity 0.2s;
  }
  :global(html[data-typing]) .dock { opacity: 0; visibility: hidden; }
  .capsule {
    pointer-events: auto;
    display: flex;
    align-items: center;
    height: 50px;
    padding: 0 6px;
    border-radius: 25px;
    /* Opaque enough that verses scrolling beneath don't show through the controls. */
    background: color-mix(in srgb, var(--bg-elevated) 92%, transparent);
    -webkit-backdrop-filter: blur(30px) saturate(180%);
    backdrop-filter: blur(30px) saturate(180%);
    box-shadow: 0 6px 28px rgba(0, 0, 0, 0.16), 0 0 0 0.5px var(--separator);
    animation: rise 0.3s var(--ease-ios);
  }
  @keyframes rise { from { transform: translateY(12px) scale(0.96); opacity: 0; } }
  .capsule button { display: grid; place-items: center; min-width: 44px; height: 44px; color: var(--label); }
  /* Tucked while reading: the bar's row slides up under the status bar, whose strip stays; the capsule keeps just
     its label, a tap from the navigator. */
  .bar { transition: transform 0.3s var(--ease-ios); }
  .bar > :global(*) { transition: opacity 0.2s; }
  .bar.tucked { transform: translateY(-48px); }
  .bar.tucked > :global(*) { opacity: 0; pointer-events: none; }
  .chapter { transition: height 0.3s var(--ease-ios), transform 0.3s var(--ease-ios); }
  .chapter button { transition: min-width 0.3s var(--ease-ios), width 0.3s var(--ease-ios), opacity 0.2s; }
  .chapter.compact { height: 38px; transform: translateY(8px); }
  .chapter.compact button:not(.label) { min-width: 0; width: 0; opacity: 0; overflow: hidden; pointer-events: none; }
  .chapter.compact .label { min-width: 0; height: 38px; }
  .chapter .label { font: 600 15px/20px var(--font-ui); padding: 0 10px; min-width: 110px; }
  .tools button { color: var(--tint); }
  .swatch::after { content: ''; width: 26px; height: 26px; border-radius: 50%; background: var(--c); box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.15); }
  .fab {
    pointer-events: auto;
    display: grid;
    place-items: center;
    width: 50px;
    height: 50px;
    border-radius: 25px;
    background: var(--tint-fill);
    color: #fff;
    box-shadow: 0 6px 28px rgba(0, 0, 0, 0.16), 0 0 0 0.5px var(--separator);
    animation: rise 0.3s var(--ease-ios);
  }
  .fab.off { opacity: 0.35; }
</style>
