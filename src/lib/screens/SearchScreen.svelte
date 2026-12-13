<script lang="ts">
  // Search: the Bible (every imported translation, shown in the one being read, misspellings answered with the
  // nearest real words), the owner's own notes and topics, or the study Bible. A search bar in the navigation bar,
  // the source as a segmented control, and for the Bible one row of filter pills under it, filling it: which books,
  // which translation, and the order. Each names itself until set, then shows its value, tinted; tapping one opens
  // its choices as a row of options just below, in place, rather than a floating menu.
  import { onMount } from 'svelte'
  import { Search as SearchIcon, X, ChevronDown } from '@lucide/svelte'
  import { slide } from 'svelte/transition'
  import Segmented from '../ui/Segmented.svelte'
  import type { MenuItem } from '../ui/Menu.svelte'
  import { search } from '../searchFilters.svelte'
  import { allBooks, booksLabel, rankByMatch, OLD_TESTAMENT, NEW_TESTAMENT } from '../data/searchFilters'
  import Empty from '../ui/Empty.svelte'
  import { db } from '../db/client.svelte'
  import { nav } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { tagColor } from '../settings.svelte'
  import { getBook, chapterName } from '../data/books'
  import { createVocabulary, buildQuery, fold, type Vocabulary } from '../data/vocabulary'
  import { passageLabel, spanLabel } from '../labels'
  import { indexSubject } from '../rich'
  import { original } from '../original/client.svelte'
  import { couldLookupOriginal, strongLabel, type LexiconHit } from '../original/study'
  import type { Article, PassageWithTags, StudyNote, Tag, Verse } from '../types'

  let { query: initial = '' }: { query?: string } = $props()
  let query = $state(initial)
  type Source = 'bible' | 'mine' | 'study'
  let source = $state<Source>('bible')
  let field: HTMLInputElement

  type Results =
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'bible'; hits: { verse: Verse; inCurrent: boolean; otherId: number | null }[]; highlight: string[]; shown: string[]; lexicon: LexiconHit[] }
    | { kind: 'mine'; passages: PassageWithTags[]; tags: Tag[] }
    | { kind: 'study'; notes: StudyNote[]; articles: Article[] }
  let results = $state<Results>({ kind: 'idle' })

  let vocab: Promise<Vocabulary> | null = null
  /** The word list for spelling suggestions; built once from the whole index, ahead of the first search. */
  function vocabulary() {
    vocab ??= db.vocabulary().then((rows) => createVocabulary(new Map(rows.map((r) => [r.term, r.doc]))))
    return vocab
  }

  onMount(() => {
    nav.titles[nav.stack.length - 1] = 'Search'
    // The Search button primed the keyboard, so focus can move here at once; a timer would lose it on iOS.
    field?.focus({ preventScroll: true })
    vocabulary()
  })

  const book = reader.current.book
  const filters = $derived(search.filters)
  /** The one translation searched, if it's still installed. */
  const only = $derived((reader.translations ?? []).find((t) => t.id === filters.only) ?? null)

  const bookItems = $derived.by<MenuItem[]>(() => {
    const f = filters
    const pick = (from: number, to: number) => () => { search.filters = { ...f, from, to } }
    return [
      { label: 'All books', checked: allBooks(f), run: pick(1, 999) },
      { label: OLD_TESTAMENT.name, checked: f.from === 1 && f.to === 39, run: pick(1, 39) },
      { label: NEW_TESTAMENT.name, checked: f.from === 40 && f.to === 66, run: pick(40, 66) },
      { label: getBook(book).name, checked: f.from === book && f.to === book, run: pick(book, book) },
      {
        label: 'Choose…',
        run: () => {
          field?.blur()
          nav.open({ kind: 'books', chosen: allBooks(f) ? null : { from: f.from, to: f.to }, ondone: (r) => { search.filters = { ...search.filters, ...(r ?? { from: 1, to: 999 }) } } })
        },
      },
    ]
  })
  const translationItems = $derived<MenuItem[]>([
    { label: 'All translations', checked: only == null, run: () => { search.filters = { ...filters, only: null } } },
    ...(reader.translations ?? []).map((t) => ({ label: t.abbreviation, checked: only?.id === t.id, run: () => { search.filters = { ...filters, only: t.id } } })),
  ])
  /** The filter whose choices are showing under the pills, if any. */
  let openPill = $state<'books' | 'translation' | 'sort' | null>(null)
  const pills = $derived([
    { key: 'books' as const, title: 'Books to search', label: booksLabel(filters.from, filters.to), on: !allBooks(filters) },
    ...((reader.translations ?? []).length > 1
      ? [{ key: 'translation' as const, title: 'Translation to search', label: only?.abbreviation ?? 'Translation', on: only != null }]
      : []),
    { key: 'sort' as const, title: 'Sort by', label: filters.sort === 'best' ? 'Best match' : 'Sort', on: filters.sort === 'best' },
  ])
  const sortItems = $derived<MenuItem[]>([
    { label: 'Bible order', checked: filters.sort === 'bible', run: () => { search.filters = { ...filters, sort: 'bible' } } },
    { label: 'Best match', checked: filters.sort === 'best', run: () => { search.filters = { ...filters, sort: 'best' } } },
  ])
  const abbreviations = $derived(new Map((reader.translations ?? []).map((t) => [t.id, t.abbreviation])))

  let timer: ReturnType<typeof setTimeout> | undefined
  $effect(() => {
    const q = query.trim()
    const [src, f, t, o] = [source, filters, reader.translation, only]
    clearTimeout(timer)
    if (!q || !t) {
      results = { kind: 'idle' }
      return
    }
    // Debounce typing. Each search carries a number; a slower, older one (another source or scope) can't overwrite
    // a newer result.
    const mine = ++searchId
    const show = (r: Results) => {
      if (mine === searchId) results = r
    }
    timer = setTimeout(async () => {
      show({ kind: 'loading' })
      if (src === 'mine') return show({ kind: 'mine', ...(await db.searchMine(q)) })
      if (src === 'study') return show({ kind: 'study', ...(await db.searchStudy(q)) })
      const words = await vocabulary()
      const fts = buildQuery(q, (w, prefix) => (words.has(w, prefix) ? [] : words.similar(w, prefix)))
      const lexiconPromise = couldLookupOriginal(q) ? original.searchLexicon(q).catch(() => []) : Promise.resolve<LexiconHit[]>([])
      if (!fts) {
        const lexicon = await lexiconPromise
        return show(lexicon.length ? { kind: 'bible', hits: [], highlight: [], shown: [], lexicon } : { kind: 'idle' })
      }
      const [found, lexicon] = await Promise.all([
        db.search(o?.id ?? t.id, fts.match, f.from, f.to, 1000, o?.id ?? null).catch(() => []),
        lexiconPromise,
      ])
      const typed = new Set(fts.typed)
      const hits = f.sort === 'best' ? rankByMatch(found, (h) => h.verse.text, fts.typed, fts.highlight.filter((w) => !typed.has(w))) : found
      show({ kind: 'bible', hits, highlight: fts.highlight, shown: fts.shown, lexicon })
    }, 220)
  })
  let searchId = 0

  const terms = $derived(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])

  /** The text with words matching a term in bold; `anywhere` also matches inside words, as Study search does. */
  function emphasise(text: string, words: string[], anywhere = false) {
    const out: { t: string; b: boolean }[] = []
    let at = 0
    for (const m of text.matchAll(/[\p{L}\p{N}’']+/gu)) {
      // Folded like the index (accents dropped), so an accented word the search matched is bolded too.
      const w = fold(m[0])
      const hit = words.some((x) => (anywhere ? w.includes(x) : w.startsWith(x)))
      if (m.index! > at) out.push({ t: text.slice(at, m.index), b: false })
      out.push({ t: m[0], b: hit })
      at = m.index! + m[0].length
    }
    out.push({ t: text.slice(at), b: false })
    return out
  }

  /** The text around the first match, so long notes show why they matched; block edges become spaces. */
  function snippet(html: string, words: string[], headword?: string) {
    let text = new DOMParser().parseFromString(html.replace(/<\/?(p|br|tr|td|th|li|div|h\d)[^>]*>/g, ' '), 'text/html').body.textContent ?? ''
    if (headword) text = expandHeadword(text, headword)
    const lower = text.toLowerCase()
    const at = Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0), Infinity)
    if (!isFinite(at) || at < 60) return text
    const from = text.indexOf(' ', at - 60)
    return '…' + text.slice(from + 1)
  }

  /** The index prints its headword as its first letter ("anointed with g"); spelt out, the match shows. */
  function expandHeadword(text: string, title: string) {
    const word = indexSubject(title).subject.toLowerCase()
    const c = word[0]
    if (!c || 'aio'.includes(c)) return text
    return text.replace(new RegExp(`(?<![\\p{L}'’])${c}(?!\\p{L})`, 'giu'), (m) => (m === m.toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word))
  }

  /** Every result lands in the reader with its verses lit: one verse, or a passage up to [through]. */
  function open(b: number, c: number, v: number, through?: number) {
    reader.jumpTo(b, c, v, true, through)
    nav.home()
  }

  /** A study note lands the same way, on its verses, and opens over them as it would from the reader. */
  function openNote(n: StudyNote) {
    const chapter = Math.floor(n.start / 1000)
    const start = n.start % 1000 || 1
    const end = Math.floor(n.end / 1000) === chapter && n.end % 1000 < 999 ? Math.max(start, n.end % 1000) : start
    open(n.book, chapter, start, end)
    nav.open({ kind: 'study', ref: { book: n.book, chapter }, start, end })
  }

  const kindOf = (a: Article) => (a.anchor.startsWith('conc') ? 'Index' : a.anchor.startsWith('art') ? 'Essay' : a.anchor.startsWith('bk') ? 'Introduction' : 'Chart')
</script>

<div class="page">
  <header class="bar">
    <div class="row">
      <div class="searchbar">
        <SearchIcon size={17} strokeWidth={2.2} />
        <input
          bind:this={field}
          bind:value={query}
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          autocapitalize="off"
          placeholder={source === 'bible' ? `Search ${only ? only.abbreviation : (reader.translations ?? []).map((t) => t.abbreviation).join(' and ')}` : source === 'mine' ? 'Search your notes and topics' : 'Search the study notes'}
          onkeydown={(e) => e.key === 'Enter' && field.blur()}
        />
        {#if query}<button class="clear" aria-label="Clear" onclick={() => (query = '')}><X size={14} strokeWidth={3} /></button>{/if}
      </div>
      <button class="cancel pressable" onclick={() => nav.pop()}>Cancel</button>
    </div>
    <div class="controls">
      <Segmented options={(reader.hasStudy ? ['bible', 'mine', 'study'] : ['bible', 'mine']) as Source[]} value={source} label={(s) => ({ bible: 'Bible', mine: 'Mine', study: 'Study' })[s]} onchange={(s) => (source = s)} />
      {#if source === 'bible'}
        <div class="filters" role="group" aria-label="Search filters">
          {#each pills as p (p.key)}
            <button class="pill" class:on={p.on} class:open={openPill === p.key} aria-expanded={openPill === p.key} onclick={() => (openPill = openPill === p.key ? null : p.key)}>
              <span class="pill-label">{p.label}</span><span class="chev"><ChevronDown size={14} strokeWidth={2.4} /></span>
            </button>
          {/each}
        </div>
        {#if openPill}
          {@const choices = openPill === 'books' ? bookItems : openPill === 'translation' ? translationItems : sortItems}
          <div class="tray" role="group" aria-label={pills.find((p) => p.key === openPill)?.title} transition:slide={{ duration: 220 }}>
            {#each choices as c (c.label)}
              <button class="option" class:on={c.checked} aria-pressed={!!c.checked} onclick={() => { openPill = null; c.run() }}>{c.label}</button>
            {/each}
          </div>
        {/if}
      {/if}
    </div>
  </header>

  {#snippet none()}
    <Empty icon={SearchIcon} title="No Results for “{query.trim()}”" detail="Check the spelling or try a new search." />
  {/snippet}
  <div class="results scroll" onscroll={() => field?.blur()}>
    {#if results.kind === 'bible'}
      {@const r = results}
      {#if r.hits.length === 0 && r.lexicon.length === 0}
        {@render none()}
      {:else}
        {#if r.lexicon.length > 0}
          <section class="lexicon" class:followed={r.hits.length > 0}>
            <h3 class="lex-head">Hebrew &amp; Greek</h3>
            {#each r.lexicon as hit (hit.strongs.join(','))}
              {@const hebrew = hit.strongs[0]?.startsWith('H')}
              <button
                class="hit row-press"
                onclick={() => {
                  field?.blur()
                  nav.open({ kind: 'original', strongs: hit.strongs })
                }}
              >
                <span class="lex-line" dir="ltr">
                  <bdi class="lex-lemma" style:font-family={hebrew ? "'Ezra SIL', serif" : "'Gentium Plus', serif"} lang={hebrew ? 'he' : 'el'}>{hit.lemma}</bdi>
                  {#if hit.translit}<span class="lex-sep" aria-hidden="true">·</span><i class="lex-tl">{hit.translit}</i>{/if}
                </span>
                <span class="lex-sub">{[hit.gloss, `${hit.uses} ${hit.uses === 1 ? 'time' : 'times'}`, strongLabel(hit.strongs)].filter(Boolean).join(' · ')}</span>
              </button>
            {/each}
          </section>
        {/if}
        {#if r.hits.length > 0}
          {@const others = [...new Set(r.hits.filter((h) => !h.inCurrent).map((h) => abbreviations.get(h.otherId ?? 0)).filter(Boolean))]}
          {@const allOther = r.hits.every((h) => !h.inCurrent) && others.length === 1}
          <div class="summary">
            <span>
              {[
                r.hits.length >= 1000 ? '1,000+ verses' : `${r.hits.length} verse${r.hits.length === 1 ? '' : 's'}`,
                allOther ? `matched in ${others[0]}` : '',
                r.shown.length ? `also searched ${r.shown.join(', ')}` : '',
              ].filter(Boolean).join(' · ')}
            </span>
          </div>
          {#each r.hits as h (h.verse.id)}
            <button class="hit row-press" onclick={() => open(h.verse.book, h.verse.chapter, h.verse.verse)}>
              <span class="ref">{chapterName(h.verse.book)} {h.verse.chapter}:{h.verse.verse}{#if !h.inCurrent && !allOther}<span class="other"> · matched in {abbreviations.get(h.otherId ?? 0)}</span>{/if}</span>
              <span class="text reading">{#each emphasise(h.verse.text.replace(/\n/g, ' '), r.highlight) as p}{#if p.b}<b>{p.t}</b>{:else}{p.t}{/if}{/each}</span>
            </button>
          {/each}
        {/if}
      {/if}
    {:else if results.kind === 'mine'}
      {@const r = results}
      {#if !r.passages.length && !r.tags.length}{@render none()}{/if}
      {#each r.tags as t (t.id)}
        <button class="hit row row-press" onclick={() => nav.push({ kind: 'topic', tagId: t.id })}>
          <span class="dot" style:background={tagColor(t.color)}></span>
          <span class="col"><span class="name">{t.name}</span>{#if t.description}<span class="snip">{t.description}</span>{/if}</span>
        </button>
      {/each}
      {#each r.passages as p (p.passage.id)}
        <button class="hit row-press" disabled={p.passage.book === 0} onclick={() => open(p.passage.book, p.passage.chapter, p.passage.verseStart, p.passage.verseEnd)}>
          <span class="ref" class:free={p.passage.book === 0}>{passageLabel(p.passage)}</span>
          <span class="snip">{#each emphasise(p.passage.note, terms) as x}{#if x.b}<b>{x.t}</b>{:else}{x.t}{/if}{/each}</span>
        </button>
      {/each}
    {:else if results.kind === 'study'}
      {@const r = results}
      {#if !r.notes.length && !r.articles.length}{@render none()}{/if}
      <!-- Titles that name the subject first, then the study notes, then articles that only mention it. -->
      {@const named = r.articles.filter((a) => terms.some((t) => new RegExp(`(^|[^\\p{L}])${t}`, 'iu').test(a.title)))}
      {@const mentioning = r.articles.filter((a) => !named.includes(a))}
      {#snippet articleRow(a: Article)}
        <button class="hit row-press" onclick={() => nav.open({ kind: 'study', ref: null, start: 0, end: 0, place: { article: a.anchor } })}>
          <span class="headrow"><span class="name">{a.anchor.startsWith('conc') ? indexSubject(a.title).subject : a.title}</span><span class="kind">{kindOf(a)}</span></span>
          <span class="snip">{#each emphasise(snippet(a.html, terms, a.anchor.startsWith('conc') ? a.title : undefined), terms, true) as x}{#if x.b}<b>{x.t}</b>{:else}{x.t}{/if}{/each}</span>
        </button>
      {/snippet}
      {#each named as a (a.id)}{@render articleRow(a)}{/each}
      {#each r.notes as n (n.id)}
        <button class="hit row-press" onclick={() => openNote(n)}>
          <span class="headrow"><span class="ref">{spanLabel(n.book, n.start, n.end)}</span><span class="kind">Study note</span></span>
          <span class="snip">{#each emphasise(snippet(n.html, terms), terms, true) as x}{#if x.b}<b>{x.t}</b>{:else}{x.t}{/if}{/each}</span>
        </button>
      {/each}
      {#each mentioning as a (a.id)}{@render articleRow(a)}{/each}
    {/if}
  </div>
</div>

<style>
  .page { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--bg); }
  .bar {
    flex: none;
    padding-top: var(--safe-top);
    background: var(--bar);
    -webkit-backdrop-filter: saturate(180%) blur(20px);
    backdrop-filter: saturate(180%) blur(20px);
    box-shadow: 0 0.5px 0 var(--separator);
  }
  .row { display: flex; align-items: center; gap: 10px; padding: 6px 16px 0; }
  .cancel { font: var(--t-body); color: var(--tint); min-height: 44px; }
  .searchbar { flex: 1; display: flex; align-items: center; gap: 6px; height: 38px; padding: 0 10px; border-radius: 10px; background: var(--fill-3); color: var(--label-2); }
  .searchbar input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font: var(--t-body); color: var(--label); -webkit-appearance: none; }
  .searchbar input::-webkit-search-cancel-button { display: none; }
  .clear { display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--label-3); color: var(--bg); }
  .controls { display: flex; flex-direction: column; gap: 10px; padding: 10px 16px 12px; }
  /* The filter pills fill the row, each as wide as its label needs plus an even share of the rest. */
  .filters {
    display: flex;
    gap: 8px;
    --ink: var(--tint);
  }
  :global([data-theme='dark']) .filters,
  :global([data-theme='dark']) .tray { --ink: color-mix(in srgb, var(--tint) 65%, white); }
  .pill {
    flex: 1 1 auto;
    min-width: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 34px;
    padding: 0 12px;
    border-radius: 999px;
    background: var(--fill-2);
    color: var(--label);
    font: 500 15px/20px var(--font-ui);
    white-space: nowrap;
    transition: background 0.2s;
  }
  .pill-label { overflow: hidden; text-overflow: ellipsis; }
  .pill.on { background: color-mix(in srgb, var(--tint) 16%, transparent); color: var(--ink); }
  .pill.open { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--tint) 55%, transparent); }
  .chev { display: grid; flex: none; transition: transform 0.25s var(--ease-ios); }
  .pill.open .chev { transform: rotate(180deg); }
  /* A pill's choices, in place under the row: options that wrap, the current one tinted. */
  .tray { display: flex; flex-wrap: wrap; gap: 8px; --ink: var(--tint); }
  .option {
    height: 34px;
    padding: 0 14px;
    border-radius: 999px;
    background: var(--bg);
    box-shadow: inset 0 0 0 1px var(--separator);
    color: var(--label);
    font: 15px/20px var(--font-ui);
    white-space: nowrap;
  }
  .option.on { background: color-mix(in srgb, var(--tint) 16%, transparent); box-shadow: none; color: var(--ink); font-weight: 600; }
  .results { flex: 1; padding-bottom: calc(var(--safe-bottom) + 24px); }
  .summary { font: var(--t-footnote); color: var(--label-2); margin: 12px 20px 2px; }
  .hit { position: relative; display: flex; flex-direction: column; gap: 3px; width: 100%; text-align: left; padding: 12px 20px; }
  .hit + .hit::before { content: ''; position: absolute; top: 0; left: 20px; right: 0; height: 0.5px; background: var(--separator); }
  .hit.row { flex-direction: row; align-items: center; gap: 12px; }
  .col { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .ref { font: var(--t-subhead); font-weight: 600; color: var(--tint); }
  .ref.free { color: var(--label-2); }
  .other { font-weight: 400; color: var(--label-2); }
  .text { font-size: 17px; line-height: 1.5; }
  .text b { font-weight: 700; }
  .name { font: var(--t-headline); }
  .snip { font: var(--t-subhead); color: var(--label-2); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .snip b { color: var(--label); }
  .headrow { display: flex; align-items: baseline; gap: 12px; }
  .headrow > :first-child { flex: 1; }
  .kind { font: var(--t-caption); color: var(--label-2); }
  .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .lexicon.followed { border-bottom: 0.5px solid var(--separator); padding-bottom: 4px; }
  .lex-head {
    font: 600 12px/16px var(--font-ui);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--label-2);
    margin: 12px 20px 2px;
  }
  .lex-line { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0; font: var(--t-body); color: var(--label); }
  .lex-lemma { font-size: 20px; line-height: 26px; color: var(--label); }
  .lex-sep { color: var(--label-2); padding: 0 6px; }
  .lex-tl { font: italic 400 16px/22px var(--font-ui); color: var(--label-2); }
  .lex-sub { font: var(--t-subhead); color: var(--label-2); }
</style>
