<script lang="ts">
  // Book → chapter → (optional) verse, with big tiles, plus a search field that jumps straight to a typed reference
  // and the recent places as capsules. Stages slide sideways like a navigation stack inside the sheet.
  import { ChevronLeft, Search, X, History } from '@lucide/svelte'
  import Sheet from '../ui/Sheet.svelte'
  import Toggle from '../ui/Toggle.svelte'
  import Empty from '../ui/Empty.svelte'
  import { reader } from '../reader.svelte'
  import { settings } from '../settings.svelte'
  import { nav } from '../nav.svelte'
  import { db } from '../db/client.svelte'
  import { BOOKS, getBook, chapterName, filterBooks } from '../data/books'
  import { parseReference, hasChapter, bookPart } from '../data/reference'
  import { label } from '../labels'

  let { onclose }: { onclose: () => void } = $props()
  let sheet: Sheet

  type Stage = { kind: 'books' } | { kind: 'chapters'; book: number } | { kind: 'verses'; book: number; chapter: number }
  let stage = $state<Stage>({ kind: 'books' })
  let forward = $state(true)
  let query = $state('')
  let verses = $state<number[]>([])

  const byBook = $derived.by(() => {
    const m = new Map<number, number[]>()
    for (const c of reader.chapters) m.set(c.book, [...(m.get(c.book) ?? []), c.chapter])
    return m
  })
  const singleChapter = (b: number) => byBook.get(b)?.length === 1
  const shown = $derived(filterBooks(bookPart(query)).filter((b) => byBook.has(b.number)))
  // Only offer "Go to" once a chapter is typed, so "1 john" still just filters the grid.
  const parsed = $derived(hasChapter(query) ? parseReference(query, singleChapter) : null)
  const current = $derived(reader.current)
  const recents = $derived(
    reader.recents.filter((r) => !(r.book === current.book && r.chapter === current.chapter) && byBook.has(r.book)).slice(0, 6),
  )

  function go(book: number, chapter: number, verse?: number, through?: number) {
    reader.jumpTo(book, chapter, verse, true, through)
    sheet.dismiss()
  }

  function to(next: Stage) {
    const depth = (s: Stage) => (s.kind === 'books' ? 0 : s.kind === 'chapters' ? 1 : 2)
    forward = depth(next) > depth(stage)
    stage = next
    if (next.kind === 'verses' && reader.translation) {
      db.verseNumbers(reader.translation.id, next.book, next.chapter).then((v) => (verses = v.length ? v : [1]))
    }
  }

  function chooseBook(book: number) {
    const list = byBook.get(book) ?? []
    if (list.length === 1 && !settings.value.pickVerse) go(book, list[0])
    else if (list.length === 1) to({ kind: 'verses', book, chapter: list[0] })
    else to({ kind: 'chapters', book })
  }

  function chooseChapter(book: number, chapter: number) {
    if (settings.value.pickVerse) to({ kind: 'verses', book, chapter })
    else go(book, chapter)
  }

  function back() {
    if (stage.kind === 'verses' && (byBook.get(stage.book)?.length ?? 0) > 1) to({ kind: 'chapters', book: stage.book })
    else to({ kind: 'books' })
  }

  function submit() {
    if (parsed) {
      const list = byBook.get(parsed.book) ?? []
      if (list.length) go(parsed.book, Math.min(Math.max(parsed.chapter, list[0]), list[list.length - 1]), parsed.verse, parsed.verseEnd)
    } else if (shown.length === 1) chooseBook(shown[0].number)
  }

  const title = $derived(
    stage.kind === 'books' ? 'Books' : stage.kind === 'chapters' ? getBook(stage.book).name : `${chapterName(stage.book)} ${stage.chapter}`,
  )
  const bookName = (b: number) => (getBook(b).name.length <= 10 ? getBook(b).name : getBook(b).short)
  // Back names the stage it returns to, as pushed screens do.
  const backLabel = $derived(stage.kind === 'verses' && (byBook.get(stage.book)?.length ?? 0) > 1 ? bookName(stage.book) : 'Books')
  const ot = $derived(shown.filter((b) => !b.isNewTestament))
  const nt = $derived(shown.filter((b) => b.isNewTestament))

</script>

<Sheet bind:this={sheet} {onclose} full>
  {#snippet header()}
    <div class="top">
      {#if stage.kind !== 'books'}
        <button class="back pressable" onclick={back}><ChevronLeft size={28} strokeWidth={2.2} /><span>{backLabel}</span></button>
      {:else}
        <span class="side"></span>
      {/if}
      <h2>{title}</h2>
      <span class="side right">
        {#if stage.kind === 'chapters' && reader.introBooks.has(stage.book)}
          {@const b = stage.book}
          <button class="pressable tint" onclick={() => nav.open({ kind: 'study', ref: null, start: 0, end: 0, place: { article: `bk${String(b).padStart(2, '0')}` } })}>Introduction</button>
        {/if}
      </span>
    </div>
    {#if stage.kind === 'books'}
      <div class="searchbar">
        <Search size={17} strokeWidth={2.2} />
        <input
          bind:value={query}
          placeholder="Book or reference, e.g. jn 3:16"
          autocomplete="off"
          autocapitalize="off"
          enterkeyhint="go"
          onkeydown={(e) => e.key === 'Enter' && submit()}
        />
        {#if query}<button class="clear" aria-label="Clear" onclick={() => (query = '')}><X size={14} strokeWidth={3} /></button>{/if}
      </div>
    {:else if stage.kind === 'chapters'}
      <div class="pick">
        <span>Pick verse</span>
        <Toggle checked={settings.value.pickVerse} label="Pick verse" onchange={(v) => settings.update({ pickVerse: v })} />
      </div>
    {/if}
  {/snippet}

  {#key stage}
    <div class="stage" class:back={!forward}>
      {#if stage.kind === 'books'}
        {#if parsed}
          <button class="goto pressable" onclick={submit}>
            Go to {label(parsed.book, parsed.chapter)}{parsed.verse ? `:${parsed.verse}` : ''}
          </button>
        {/if}
        {#if !query && recents.length}
          <div class="recents">
            <History size={18} strokeWidth={2} />
            {#each recents as r}
              <button class="chip pressable" onclick={() => go(r.book, r.chapter, r.verse > 1 ? r.verse : undefined)}>
                {getBook(r.book).short} {r.chapter}{r.verse > 1 ? `:${r.verse}` : ''}
              </button>
            {/each}
          </div>
        {/if}
        {#if query.trim() && !parsed && !shown.length}<Empty icon={Search} title="No Books for “{query.trim()}”" detail="Type a book’s name, or a reference such as jn 3:16." />{/if}
        {#each [['Old Testament', ot], ['New Testament', nt]] as [heading, list]}
          {#if (list as typeof BOOKS[number][]).length}
            <h3>{heading}</h3>
            <div class="grid books">
              {#each list as typeof BOOKS[number][] as b (b.number)}
                <button class="tile pressable" class:current={b.number === current.book} aria-label={b.name} aria-current={b.number === current.book ? 'page' : undefined} onclick={() => chooseBook(b.number)}>{b.short}</button>
              {/each}
            </div>
          {/if}
        {/each}
      {:else if stage.kind === 'chapters'}
        {@const book = stage.book}
        <div class="grid numbers">
          {#each byBook.get(book) ?? [] as c}
            <button class="tile pressable" class:current={book === current.book && c === current.chapter} aria-current={book === current.book && c === current.chapter ? 'page' : undefined} onclick={() => chooseChapter(book, c)}>{c}</button>
          {/each}
        </div>
      {:else}
        {@const s = stage}
        <div class="grid numbers">
          {#each verses as v}
            <button class="tile pressable" onclick={() => go(s.book, s.chapter, v)}>{v}</button>
          {/each}
        </div>
      {/if}
    </div>
  {/key}
</Sheet>

<style>
  .top { display: flex; align-items: center; padding: 0 12px 6px; min-height: 44px; }
  .top h2 { flex: 1; text-align: center; font: var(--t-headline); margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .side { width: 100px; flex: none; display: flex; }
  .side.right { justify-content: flex-end; }
  .side button { font: var(--t-body); min-height: 44px; }
  .back { width: 100px; flex: none; display: flex; align-items: center; color: var(--tint); font: var(--t-body); min-height: 44px; margin-left: -6px; }
  .back span { margin-left: -4px; }
  .searchbar {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 2px 16px 10px;
    padding: 0 10px;
    height: 38px;
    border-radius: 10px;
    background: var(--fill-3);
    color: var(--label-2);
  }
  .searchbar input { flex: 1; border: 0; outline: 0; background: transparent; font: var(--t-body); color: var(--label); }
  .searchbar input::placeholder { color: var(--label-2); }
  .clear { display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--label-3); color: var(--bg-sheet); }
  .pick { display: flex; align-items: center; justify-content: flex-end; gap: 10px; padding: 0 16px 10px; font: var(--t-subhead); color: var(--label-2); }
  .stage { padding: 4px 16px 24px; animation: in-forward 0.32s var(--ease-ios); }
  .stage.back { animation-name: in-back; }
  @keyframes in-forward { from { transform: translateX(24%); opacity: 0; } }
  @keyframes in-back { from { transform: translateX(-24%); opacity: 0; } }
  .goto {
    display: block;
    width: 100%;
    margin-bottom: 12px;
    padding: 14px 16px;
    border-radius: 14px;
    background: var(--tint-fill);
    color: #fff;
    font: var(--t-headline);
    text-align: left;
  }
  .recents { display: flex; align-items: center; gap: 8px; overflow-x: auto; margin: 0 -16px 6px; padding: 2px 16px 8px; color: var(--label-2); scrollbar-width: none; }
  .recents::-webkit-scrollbar { display: none; }
  .chip { flex: none; padding: 7px 14px; border-radius: 999px; background: var(--fill-3); font: 500 15px/20px var(--font-ui); color: var(--label); white-space: nowrap; }
  h3 { font: var(--t-footnote); text-transform: uppercase; letter-spacing: 0.02em; color: var(--label-2); margin: 14px 4px 8px; }
  .grid { display: grid; gap: 8px; }
  /* Big tiles, as the owner asked: four books a row, five numbers a row. */
  .books { grid-template-columns: repeat(4, 1fr); }
  .numbers { grid-template-columns: repeat(5, 1fr); }
  .tile {
    height: 58px;
    border-radius: 14px;
    background: var(--fill-3);
    font: 600 19px/24px var(--font-ui);
    color: var(--label);
  }
  :global([data-theme='light']) .tile { background: var(--cell); box-shadow: 0 0.5px 0 var(--separator); }
  .tile.current { background: color-mix(in srgb, var(--tint) 24%, transparent); color: var(--tint); }
</style>
