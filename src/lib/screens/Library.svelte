<script lang="ts">
  // "Study": the owner's topics, notes and highlights, and the study Bible's topical index, under a segmented
  // control. "+" makes a new topic or a new note on its own, depending on the tab.
  import { onMount } from 'svelte'
  import { Plus, Search as SearchIcon, X, ChevronRight, Tag as TagIcon, NotebookPen, Highlighter } from '@lucide/svelte'
  import Empty from '../ui/Empty.svelte'
  import Page from '../ui/Page.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import NoteEditor from '../ui/NoteEditor.svelte'
  import PassageCard from '../ui/PassageCard.svelte'
  import TopicDialog from '../ui/TopicDialog.svelte'
  import { primeKeyboard } from '../keyboard'
  import { db, onChange } from '../db/client.svelte'
  import { nav } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { settings, tagColor, colourName } from '../settings.svelte'
  import { chapterName } from '../data/books'
  import { indexSubject } from '../rich'
  import type { Article, PassageWithTags, Tag } from '../types'

  type Tab = 'topics' | 'notes' | 'highlights' | 'index'
  let { tab: initial = 'topics' }: { tab?: Tab } = $props()
  let tab = $state<Tab>(initial)

  let topics = $state<(Tag & { passageCount: number })[] | null>(null)
  let notes = $state<PassageWithTags[] | null>(null)
  let highlights = $state<{ book: number; chapter: number; verse: number; color: number; text?: string }[] | null>(null)
  let index = $state<Article[] | null>(null)
  let writing = $state(false)
  let creating = $state(false)
  let filter = $state<number | null>(null)
  let query = $state('')

  async function loadTopics() { topics = await db.tagsWithCounts() }
  async function loadNotes() { notes = await db.passagesWithNotes() }
  async function loadHighlights() {
    const list = await db.highlights()
    const t = reader.translation
    highlights = await Promise.all(list.map(async (h) => ({
      ...h,
      text: t ? (await db.range(t.id, h.book, h.chapter, h.verse, h.verse))[0]?.text : undefined,
    })))
  }

  onMount(() => {
    loadTopics(); loadNotes(); loadHighlights()
    db.articleTitles('conc').then((a) => (index = a))
    const stops = [
      onChange(['tags', 'passage_tags', 'passages'], () => { loadTopics(); loadNotes() }),
      onChange(['highlights'], loadHighlights),
    ]
    return () => stops.forEach((s) => s())
  })

  const tabs: Tab[] = $derived(index?.length ? ['topics', 'notes', 'highlights', 'index'] : ['topics', 'notes', 'highlights'])
  const labels: Record<Tab, string> = { topics: 'Topics', notes: 'Notes', highlights: 'Highlights', index: 'Index' }
  const used = $derived([...new Set(highlights?.map((h) => h.color) ?? [])])
  const shownHighlights = $derived(highlights?.filter((h) => filter == null || h.color === filter) ?? [])
  const shownIndex = $derived.by(() => {
    const q = query.trim().toLowerCase()
    if (!index || !q) return index ?? []
    const starts = index.filter((a) => indexSubject(a.title).subject.toLowerCase().startsWith(q))
    return [...starts, ...index.filter((a) => !starts.includes(a) && a.title.toLowerCase().includes(q))]
  })

  // UITableView's section index: the letters down the right edge of the whole Index, touched or dragged to jump.
  const letterOf = (a: Article) => {
    const c = indexSubject(a.title).subject.charAt(0).toUpperCase()
    return c >= 'A' && c <= 'Z' ? c : '#'
  }
  const firsts = $derived.by(() => {
    const m = new Map<string, string>()
    for (const a of index ?? []) {
      const l = letterOf(a)
      if (!m.has(l)) m.set(l, a.anchor)
    }
    return m
  })
  let scroller = $state<HTMLDivElement>()
  let lastLetter = ''
  function jumpToLetter(e: PointerEvent) {
    const strip = e.currentTarget as HTMLElement
    const r = strip.getBoundingClientRect()
    const letters = [...firsts.keys()]
    const l = letters[Math.min(letters.length - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * letters.length)))]
    if (!l || l === lastLetter) return
    lastLetter = l
    scroller?.querySelector(`[data-anchor="${firsts.get(l)}"]`)?.scrollIntoView({ block: 'start' })
  }

  function open(book: number, chapter: number, verse: number, through?: number) {
    reader.jumpTo(book, chapter, verse, true, through)
    nav.home()
  }

  function openIndex(a: Article) {
    nav.open({ kind: 'study', ref: null, start: 0, end: 0, place: { article: a.anchor } })
  }
</script>

<Page title="Study" grouped bind:scroller>
  {#snippet actions()}
    {#if tab === 'topics' || tab === 'notes'}
      <button class="add pressable" aria-label={tab === 'topics' ? 'New topic' : 'New note'} onclick={() => { primeKeyboard(); if (tab === 'topics') creating = true; else writing = true }}>
        <Plus size={26} strokeWidth={2.2} />
      </button>
    {/if}
  {/snippet}

  <div class="tabs">
    <Segmented options={tabs} value={tab} label={(t) => labels[t]} onchange={(t) => (tab = t)} />
  </div>

  {#if tab === 'topics'}
    {#if topics && topics.length === 0}
      <Empty icon={TagIcon} title="No Topics Yet" detail="Select verses in the reader and add them to a topic, or tap + to start one." />
    {:else if topics}
      <div class="group">
        {#each topics as t (t.id)}
          <button class="cell topic row-press" onclick={() => nav.push({ kind: 'topic', tagId: t.id })}>
            <span class="dot" style:background={tagColor(t.color)}></span>
            <span class="grow">
              <span class="name">{t.name}</span>
              {#if t.description}<span class="desc">{t.description}</span>{/if}
            </span>
            <span class="count">{t.passageCount}</span>
            <ChevronRight size={18} strokeWidth={2.4} class="chev" />
          </button>
        {/each}
      </div>
    {/if}
  {:else if tab === 'notes'}
    <div class="cards">
      {#if writing}
        <div class="card new">
          <NoteEditor large draft={{ key: 'free' }} highlightLinks={settings.value.noteLinks} oncancel={() => (writing = false)} onsave={(t) => { writing = false; db.addNote(0, 0, 0, 0, t) }} />
        </div>
      {/if}
      {#if notes && notes.length === 0 && !writing}
        <Empty icon={NotebookPen} title="No Notes Yet" detail="Write one here, or select verses in the reader to write on them." />
      {/if}
      {#each notes ?? [] as p (p.passage.id)}
        <PassageCard {p} noteFirst onopen={open} />
      {/each}
    </div>
  {:else if tab === 'highlights'}
    {#if highlights && highlights.length === 0}
      <Empty icon={Highlighter} title="No Highlights Yet" detail="Select verses in the reader to highlight them." />
    {:else}
      {#if used.length >= 2}
        <!-- A colour filter only helps once there's more than one colour. -->
        <div class="filters">
          <button class="pill" class:on={filter == null} onclick={() => (filter = null)}>All</button>
          {#each used as c}
            <button class="pill swatch" class:on={filter === c} aria-label="Only {colourName(c)}" aria-pressed={filter === c} onclick={() => (filter = filter === c ? null : c)}>
              <span style:background={tagColor(c)}></span>
            </button>
          {/each}
        </div>
      {/if}
      <div class="group">
        {#each shownHighlights as h (`${h.book}:${h.chapter}:${h.verse}`)}
          <button class="cell hl row-press" onclick={() => open(h.book, h.chapter, h.verse)}>
            <span class="bar" style:background={tagColor(h.color)}></span>
            <span class="grow">
              <span class="ref">{chapterName(h.book)} {h.chapter}:{h.verse}</span>
              <span class="text reading">{h.text?.replace(/\n/g, ' ') ?? ''}</span>
            </span>
          </button>
        {/each}
      </div>
    {/if}
  {:else if tab === 'index'}
    <div class="search">
      <SearchIcon size={17} strokeWidth={2.2} />
      <input bind:value={query} placeholder="Find a subject, e.g. Grace" autocomplete="off" />
      {#if query}<button class="clear" aria-label="Clear" onclick={() => (query = '')}><X size={14} strokeWidth={3} /></button>{/if}
    </div>
    {#if index && !shownIndex.length}<Empty icon={SearchIcon} title="No Subjects for “{query.trim()}”" detail="Try another word, or search the study notes." />{/if}
    <div class="group">
      {#each shownIndex as a (a.anchor)}
        {@const s = indexSubject(a.title)}
        <button class="cell entry row-press" data-anchor={a.anchor} onclick={() => openIndex(a)}>
          <span class="name">{s.subject}</span>
          {#if s.also}<span class="desc">also {s.also}</span>{/if}
        </button>
      {/each}
    </div>
    {#if !query.trim() && firsts.size > 1}
      <div
        class="letters"
        role="navigation"
        aria-label="Section index"
        onpointerdown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); lastLetter = ''; jumpToLetter(e) }}
        onpointermove={(e) => e.buttons && jumpToLetter(e)}
      >
        {#each [...firsts.keys()] as l}<span>{l}</span>{/each}
      </div>
    {/if}
  {/if}
</Page>

{#if creating}<TopicDialog onclose={() => (creating = false)} />{/if}

<style>
  .add { display: grid; place-items: center; width: 44px; height: 44px; color: var(--tint); }
  .tabs { padding: 4px 16px 14px; }
  .group { margin: 0 16px; background: var(--cell); border-radius: var(--r-group); overflow: hidden; }
  .cell { position: relative; display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; padding: 12px 16px; min-height: 48px; }
  .cell + .cell::before { content: ''; position: absolute; top: 0; left: 16px; right: 0; height: 0.5px; background: var(--separator); }
  .topic + .topic::before { left: 38px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .name { font: var(--t-body); }
  .desc { font: var(--t-footnote); color: var(--label-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .count { font: var(--t-body); color: var(--label-2); }
  /* About 4,000 subjects: rows off screen skip layout and paint until scrolled near. */
  .entry { flex-direction: column; align-items: flex-start; gap: 0; content-visibility: auto; contain-intrinsic-size: auto 48px; scroll-margin-top: calc(var(--safe-top) + 52px); padding-right: 28px; }
  .letters {
    position: fixed;
    right: 2px;
    top: 50%;
    transform: translateY(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 6px 4px;
    font: 600 11px/13.5px var(--font-ui);
    color: var(--tint);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    z-index: 2;
  }
  .hl { align-items: stretch; }
  .bar { width: 4px; border-radius: 2px; flex: none; }
  .ref { font: var(--t-subhead); font-weight: 600; color: var(--tint); }
  .text { font-size: 16px; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .cards { display: flex; flex-direction: column; gap: 10px; padding: 0 16px; }
  .card.new { background: var(--cell); border-radius: var(--r-card); padding: 14px; }
  .filters { display: flex; gap: 8px; padding: 0 16px 12px; }
  .pill { height: 32px; min-width: 44px; padding: 0 14px; border-radius: 16px; background: var(--fill-3); font: 500 15px/20px var(--font-ui); }
  .pill.on { background: color-mix(in srgb, var(--tint) 24%, transparent); color: var(--tint); }
  .swatch { display: grid; place-items: center; padding: 0; }
  .swatch span { width: 16px; height: 16px; border-radius: 50%; }
  .search { display: flex; align-items: center; gap: 6px; margin: 0 16px 12px; padding: 0 10px; height: 38px; border-radius: 10px; background: var(--fill-3); color: var(--label-2); }
  .search input { flex: 1; border: 0; outline: 0; background: transparent; font: var(--t-body); color: var(--label); }
  .clear { display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--label-3); color: var(--bg); }
</style>
