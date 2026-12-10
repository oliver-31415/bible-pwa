<script lang="ts">
  // The study Bible's contents, laid out as the book itself is: what belongs to the book being read first, then the
  // whole Bible's introductions (each part's before its books), theme essays (numbered, in the order they follow the
  // Bible's story, with their authors) and charts (in Bible order, each with the verse it stands beside).
  import { tick } from 'svelte'
  import { ChevronRight } from '@lucide/svelte'
  import { getBook } from '../data/books'
  import { PARTS, partOf, byline, bookIntro, type Contents } from '../contents'

  let { page, contents, book, maps, onopen }: {
    page: '@articles' | '@intros' | '@essays' | '@charts'
    contents: Contents
    book: number
    maps: number
    onopen: (anchor: string) => void
  } = $props()

  let list: HTMLDivElement
  const part = $derived(partOf(book))
  const partIntro = $derived(part ? contents.intros.get(part.intro) : undefined)
  const here = $derived(contents.charts.filter((c) => c.place.group === getBook(book).name))
  const introCount = $derived(contents.intros.size)

  /** "Introduction to the Pentateuch"; the testaments' introductions are titled that way already. */
  const introTitle = (anchor: string, title: string) => (/^(ot|nt)intro$/.test(anchor) || /^Introduction/.test(title) ? title : `Introduction to ${title.replace(/^The /, 'the ')}`)

  // The long lists open at the book being read.
  $effect(() => {
    if (page !== '@intros' && page !== '@charts') return
    tick().then(() => {
      const row = list?.querySelector<HTMLElement>('[data-current]')
      const scroller = list?.closest<HTMLElement>('.scroll')
      if (row && scroller) scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8
    })
  })
</script>

{#snippet row(anchor: string, title: string, subtitle = '', current = false, no = '')}
  <button class="item row-press" data-current={current || undefined} aria-current={current || undefined} onclick={() => onopen(anchor)}>
    {#if no}<span class="no">{no}</span>{/if}
    <span class="text">
      <span class="title" class:current>{title}</span>
      {#if subtitle}<span class="sub">{subtitle}</span>{/if}
    </span>
  </button>
{/snippet}

{#snippet more(anchor: string, title: string, count: number, subtitle: string)}
  <button class="item row-press" onclick={() => onopen(anchor)}>
    <span class="text">
      <span class="title">{title}</span>
      <span class="sub">{subtitle}</span>
    </span>
    <span class="count">{count}</span>
    <ChevronRight size={18} strokeWidth={2.4} class="chev" />
  </button>
{/snippet}

<div class="list" bind:this={list}>
  {#if page === '@articles'}
    {@const intro = contents.intros.get(bookIntro(book))}
    {#if intro || partIntro || here.length}
      <h3 class="first">{getBook(book).name}</h3>
      {#if intro}{@render row(intro.anchor, intro.title, 'Book introduction')}{/if}
      {#if partIntro && part}{@render row(partIntro.anchor, introTitle(partIntro.anchor, partIntro.title), `The part of the Bible ${getBook(book).name} belongs to`)}{/if}
      {#each here as c (c.anchor)}{@render row(c.anchor, c.title, `Chart · ${c.place.at}`)}{/each}
    {/if}
    <h3 class:first={!(intro || partIntro || here.length)}>Whole Bible</h3>
    {#if introCount}{@render more('@intros', 'Introductions', introCount, 'Each part and book of the Bible')}{/if}
    {#if contents.essays.length}{@render more('@essays', 'Essays', contents.essays.length, 'Themes that run through the Bible’s story')}{/if}
    {#if contents.charts.length}{@render more('@charts', 'Charts', contents.charts.length, 'Tables, timelines and diagrams')}{/if}
    {#if maps}{@render more('maps', 'Maps', maps, 'Places and journeys')}{/if}
  {:else if page === '@intros'}
    <!-- The printed order: each testament's and part's introduction, then its books'. -->
    {#each PARTS as p, i (p.intro)}
      {@const own = contents.intros.get(p.intro)}
      {@const books = p.books.filter((b) => contents.intros.has(bookIntro(b)))}
      {#if own || books.length}
        <h3 class:first={i === 0} data-current={p.books.includes(book) || undefined}>{p.title}</h3>
        {#if own}{@render row(own.anchor, introTitle(own.anchor, own.title), byline(own.html))}{/if}
        {#each books as b (b)}{@render row(bookIntro(b), getBook(b).name, '', b === book)}{/each}
      {/if}
    {/each}
  {:else if page === '@essays'}
    <p class="caption">Following the Bible’s story, from creation to the new creation.</p>
    {#each contents.essays as e, i (e.anchor)}{@render row(e.anchor, e.title, byline(e.html), false, String(i + 1))}{/each}
  {:else}
    {#each contents.charts as c, i (c.anchor)}
      {#if i === 0 || contents.charts[i - 1].place.group !== c.place.group}
        <h3 class:first={i === 0} data-current={c.place.group === getBook(book).name || undefined}>{c.place.group}</h3>
      {/if}
      {@render row(c.anchor, c.title, c.place.at)}
    {/each}
  {/if}
</div>

<style>
  .list { display: flex; flex-direction: column; }
  h3 { font: var(--t-footnote); text-transform: uppercase; letter-spacing: 0.02em; color: var(--tint); margin: 22px 0 4px; }
  h3.first { margin-top: 2px; }
  /* Rows press like table cells, the highlight running to the sheet's edges. */
  .item { position: relative; display: flex; align-items: center; gap: 10px; width: calc(100% + 40px); margin: 0 -20px; text-align: left; padding: 11px 20px; }
  .item + .item::before { content: ''; position: absolute; top: 0; left: 20px; right: 0; height: 0.5px; background: var(--separator); }
  .text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .title { font: var(--t-body); }
  .title.current { color: var(--tint); font-weight: 600; }
  .sub { font: var(--t-subhead); color: var(--label-2); }
  .no { align-self: flex-start; width: 26px; flex: none; font: var(--t-body); font-variant-numeric: tabular-nums; color: var(--label-3); }
  .count { font: var(--t-body); color: var(--label-2); }
  .item :global(.chev) { color: var(--label-3); margin-right: -4px; flex: none; }
  .caption { font: var(--t-footnote); color: var(--label-2); margin: 0 0 6px; }
</style>
