<script lang="ts">
  // "Books to search": the books in sections. Tap one book, or a second to take every book between; a section's
  // name takes the whole section. Done hands the choice back to Search; dismissing keeps what was there.
  import Sheet from '../ui/Sheet.svelte'
  import { getBook } from '../data/books'
  import { SECTIONS, describeBooks, tapBook } from '../data/searchFilters'
  import type { SheetRequest } from '../nav.svelte'

  let { request, onclose }: { request: Extract<SheetRequest, { kind: 'books' }>; onclose: () => void } = $props()
  let sheet: Sheet
  let range = $state<{ from: number; to: number } | null>(request.chosen)
  let pending = $state(false)

  function tap(book: number) {
    const next = tapBook(range, pending, book)
    range = next.range
    pending = next.pending
  }

  function done() {
    if (!range) return
    request.ondone(range)
    sheet.dismiss()
  }

  const books = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
</script>

<Sheet bind:this={sheet} {onclose} full>
  {#snippet header()}
    <div class="top">
      <button class="side pressable tint" onclick={() => sheet.dismiss()}>Cancel</button>
      <div class="titles">
        <h2>Books to search</h2>
        <p>{describeBooks(range)}</p>
      </div>
      <button class="side right pressable tint done" disabled={!range} onclick={done}>Done</button>
    </div>
  {/snippet}
  <div class="body">
    {#each SECTIONS as s (s.name)}
      <button class="section pressable" onclick={() => { range = { from: s.from, to: s.to }; pending = false }}>{s.name}</button>
      <div class="grid">
        {#each books(s.from, s.to) as n (n)}
          {@const end = range != null && (n === range.from || n === range.to)}
          {@const inside = range != null && n >= range.from && n <= range.to}
          <button class="tile pressable" class:end class:inside aria-pressed={inside} aria-label={getBook(n).name} onclick={() => tap(n)}>{getBook(n).short}</button>
        {/each}
      </div>
    {/each}
  </div>
</Sheet>

<style>
  .top { display: flex; align-items: center; padding: 0 12px 8px; min-height: 44px; }
  .titles { flex: 1; text-align: center; min-width: 0; }
  .titles h2 { font: var(--t-headline); margin: 0; }
  .titles p { font: var(--t-footnote); color: var(--label-2); margin: 2px 0 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .side { width: 72px; flex: none; font: var(--t-body); min-height: 44px; color: var(--tint); text-align: left; }
  .side.right { text-align: right; }
  .done { font-weight: 600; }
  .done:disabled { color: var(--label-3); }
  /* Accent text on raised fills: lifted towards white in dark, to stay readable. */
  .body { padding: 0 16px 32px; --ink: var(--tint); }
  :global([data-theme='dark']) .body { --ink: color-mix(in srgb, var(--tint) 65%, white); }
  .section {
    display: block;
    margin: 14px 0 8px;
    padding: 2px 4px;
    font: var(--t-footnote);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    color: var(--tint);
  }
  .grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
  .tile {
    height: 46px;
    border-radius: 12px;
    background: var(--fill-3);
    font: 600 16px/20px var(--font-ui);
    color: var(--label);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0 2px;
  }
  :global([data-theme='light']) .tile { background: var(--cell); box-shadow: 0 0.5px 0 var(--separator); }
  .tile.inside { background: color-mix(in srgb, var(--tint) 22%, transparent); color: var(--ink); box-shadow: none; }
  .tile.end { background: var(--tint-fill, var(--tint)); color: #fff; }
</style>
