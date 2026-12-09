<script lang="ts">
  // Search: the Bible (every imported translation, shown in the one being read, misspellings answered with the
  // nearest real words), the owner's own notes and topics, or the study Bible. A search bar in the navigation bar,
  // the source as a segmented control; the Bible's scope (All · OT · NT · this book) is a pull-down on the results line.
  import { onMount } from 'svelte'
  import { Search as SearchIcon, X, ChevronDown } from '@lucide/svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Menu from '../ui/Menu.svelte'
  import { db } from '../db/client.svelte'
  import { nav } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { tagColor } from '../settings.svelte'
  import { getBook, chapterName } from '../data/books'
  import { createVocabulary, buildQuery, fold, type Vocabulary } from '../data/vocabulary'
  import { passageLabel, spanLabel } from '../labels'
  import { indexSubject } from '../rich'
  import type { Article, PassageWithTags, StudyNote, Tag, Verse } from '../types'

  let { query: initial = '' }: { query?: string } = $props()
  let query = $state(initial)
  type Source = 'bible' | 'mine' | 'study'
  type Scope = 'all' | 'old' | 'new' | 'book'
  let source = $state<Source>('bible')
  let scope = $state<Scope>('all')
  let field: HTMLInputElement

  type Results =
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'bible'; hits: { verse: Verse; inCurrent: boolean; otherId: number | null }[]; highlight: string[]; shown: string[] }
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
    // The Search button primed the keyboard, so focus can move here at once; a timer would lose it on iOS.
    field?.focus({ preventScroll: true })
    vocabulary()
  })

  const book = reader.current.book
  const scopeName = (s: Scope) => (s === 'all' ? 'All Books' : s === 'old' ? 'Old Testament' : s === 'new' ? 'New Testament' : getBook(book).name)
  const abbreviations = $derived(new Map((reader.translations ?? []).map((t) => [t.id, t.abbreviation])))

  let timer: ReturnType<typeof setTimeout> | undefined
  $effect(() => {
    const q = query.trim()
    const [src, sc, t] = [source, scope, reader.translation]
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
      if (!fts) return show({ kind: 'idle' })
      const [from, to] = sc === 'old' ? [1, 39] : sc === 'new' ? [40, 66] : sc === 'book' ? [book, book] : [1, 999]
      const hits = await db.search(t.id, fts.match, from, to, 1000).catch(() => [])
      show({ kind: 'bible', hits, highlight: fts.highlight, shown: fts.shown })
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

  function open(b: number, c: number, v: number) {
    reader.jumpTo(b, c, v)
    nav.home()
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
          placeholder={source === 'bible' ? `Search ${(reader.translations ?? []).map((t) => t.abbreviation).join(' and ')}` : source === 'mine' ? 'Search your notes and topics' : 'Search the study notes'}
          onkeydown={(e) => e.key === 'Enter' && field.blur()}
        />
        {#if query}<button class="clear" aria-label="Clear" onclick={() => (query = '')}><X size={14} strokeWidth={3} /></button>{/if}
      </div>
      <button class="cancel pressable" onclick={() => nav.pop()}>Cancel</button>
    </div>
    <div class="controls">
      <Segmented options={['bible', 'mine', 'study'] as Source[]} value={source} label={(s) => ({ bible: 'Bible', mine: 'Mine', study: 'Study' })[s]} onchange={(s) => (source = s)} />
    </div>
  </header>

  {#snippet scopeMenu()}
    <!-- Narrowing to a testament or book is a refinement, so it lives on the results line rather than a second bar. -->
    <Menu label="Search in" items={(['all', 'old', 'new', 'book'] as Scope[]).map((s) => ({ label: scopeName(s), checked: scope === s, run: () => (scope = s) }))}>
      <span class="scope">{scope === 'all' ? 'All' : scopeName(scope)}<ChevronDown size={13} strokeWidth={2.8} /></span>
    </Menu>
  {/snippet}

  {#snippet none()}
    <div class="none">
      <SearchIcon size={48} strokeWidth={1.6} />
      <h3>No Results for “{query.trim()}”</h3>
      <p>Check the spelling or try a new search.</p>
    </div>
  {/snippet}
  <div class="results scroll" onscroll={() => field?.blur()}>
    {#if results.kind === 'bible'}
      {@const r = results}
      {#if r.hits.length === 0}
        <div class="summary"><span></span>{@render scopeMenu()}</div>
        {@render none()}
      {:else}
        {@const others = [...new Set(r.hits.filter((h) => !h.inCurrent).map((h) => abbreviations.get(h.otherId ?? 0)).filter(Boolean))]}
        {@const allOther = r.hits.every((h) => !h.inCurrent) && others.length === 1}
        <div class="summary">
          <span>
            {[
              r.hits.length >= 1000 ? '1,000+ verses' : `${r.hits.length} verse${r.hits.length === 1 ? '' : 's'}`,
              scope !== 'all' ? `in ${scopeName(scope)}` : '',
              allOther ? `matched in ${others[0]}` : '',
              r.shown.length ? `also searched ${r.shown.join(', ')}` : '',
            ].filter(Boolean).join(' · ')}
          </span>
          {@render scopeMenu()}
        </div>
        {#each r.hits as h (h.verse.id)}
          <button class="hit row-press" onclick={() => open(h.verse.book, h.verse.chapter, h.verse.verse)}>
            <span class="ref">{chapterName(h.verse.book)} {h.verse.chapter}:{h.verse.verse}{#if !h.inCurrent && !allOther}<span class="other"> · matched in {abbreviations.get(h.otherId ?? 0)}</span>{/if}</span>
            <span class="text reading">{#each emphasise(h.verse.text.replace(/\n/g, ' '), r.highlight) as p}{#if p.b}<b>{p.t}</b>{:else}{p.t}{/if}{/each}</span>
          </button>
        {/each}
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
        <button class="hit row-press" disabled={p.passage.book === 0} onclick={() => open(p.passage.book, p.passage.chapter, p.passage.verseStart)}>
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
        <button class="hit row-press" onclick={() => nav.open({ kind: 'study', ref: { book: n.book, chapter: Math.floor(n.start / 1000) }, start: n.start % 1000 || 1, end: Math.floor(n.end / 1000) === Math.floor(n.start / 1000) && n.end % 1000 < 999 ? n.end % 1000 : n.start % 1000 || 1 })}>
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
  .results { flex: 1; padding-bottom: calc(var(--safe-bottom) + 24px); }
  .summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; font: var(--t-footnote); color: var(--label-2); margin: 6px 12px 0 20px; min-height: 44px; }
  .scope { display: inline-flex; align-items: center; gap: 3px; font: var(--t-footnote); font-weight: 600; color: var(--tint); padding: 0 8px; white-space: nowrap; }
  .none { display: flex; flex-direction: column; align-items: center; gap: 6px; margin-top: 90px; padding: 0 32px; text-align: center; color: var(--label-3); }
  .none h3 { font: var(--t-title3); color: var(--label); margin: 8px 0 0; }
  .none p { font: var(--t-subhead); color: var(--label-2); margin: 0; }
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
</style>
