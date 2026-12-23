<script lang="ts">
  // Verses grouped by book as chips. A tap shows the verse in place, with a button that opens it in the reader.
  import { bookName } from '../data/books'
  import { db } from '../db/client.svelte'
  import { reference } from '../labels'
  import { reader } from '../reader.svelte'

  let { refs, onopen, limit = 60 }: { refs: [number, number][]; onopen: (book: number, chapter: number, verse: number) => void; limit?: number } = $props()

  let all = $state(false)
  let open = $state<number | null>(null)
  let text = $state<string | null>(null)
  $effect(() => {
    void refs
    all = false
    open = null
  })

  const parts = (r: number) => ({ b: Math.floor(r / 1_000_000), c: Math.floor(r / 1000) % 1000, v: r % 1000 })
  const books = $derived.by(() => {
    const out = new Map<number, [number, number][]>()
    for (const r of all ? refs : refs.slice(0, limit)) {
      const { b } = parts(r[0])
      out.set(b, [...(out.get(b) ?? []), r])
    }
    return [...out]
  })
  const chip = ([a, z]: [number, number]) => `${parts(a).c}:${parts(a).v}${z > a ? `–${z % 1000}` : ''}`

  $effect(() => {
    const r = refs.find((x) => x[0] === open)
    const t = reader.translation?.id
    text = null
    if (!r || !t) return
    let stale = false
    const { b, c, v } = parts(r[0])
    // A long passage shows its first verses; the rest is a tap away.
    db.range(t, b, c, v, Math.min(r[1] % 1000, v + 2)).then((rows) => {
      if (!stale) text = rows.map((x) => x.text.replace(/\n/g, ' ')).join(' ') || 'Not in this translation.'
    })
    return () => (stale = true)
  })
</script>

<div class="list">
  {#each books as [b, list] (b)}
    {@const shown = list.find((r) => r[0] === open)}
    <div class="book">
      <h4>{bookName(b)}</h4>
      <div class="chips">
        {#each list as r (r[0])}
          <button class:on={open === r[0]} aria-expanded={open === r[0]} onclick={() => (open = open === r[0] ? null : r[0])}>{chip(r)}</button>
        {/each}
      </div>
      {#if shown && (text || !reader.translation)}
        {@const { b: pb, c, v } = parts(shown[0])}
        <div class="peek">
          {#if text}<p class="reading">{text}</p>{/if}
          <button class="pressable" onclick={() => onopen(pb, c, v)}>Open {reference(pb, c, v, shown[1] % 1000)}</button>
        </div>
      {/if}
    </div>
  {/each}
</div>
{#if !all && refs.length > limit}<button class="more pressable" onclick={() => (all = true)}>Show all {refs.length}</button>{/if}

<style>
  .list { display: flex; flex-direction: column; gap: 12px; padding: 12px 14px; background: var(--cell); border-radius: var(--r-group); }
  .book { display: flex; flex-direction: column; gap: 6px; }
  h4 { margin: 0; font: 600 14px/19px var(--font-ui); color: var(--label); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chips button { padding: 5px 9px; border-radius: 8px; font: 500 14px/18px var(--font-ui); color: var(--tint); background: var(--fill-3); }
  .chips button.on { background: var(--tint-fill); color: #fff; }
  .peek { padding: 6px 0 2px; display: flex; flex-direction: column; gap: 6px; }
  .peek p { margin: 0; padding-left: 12px; border-left: 2px solid var(--separator-opaque); font-size: 16px; line-height: 1.45; }
  .peek button { align-self: flex-end; font: 600 14px/18px var(--font-ui); color: var(--tint); padding: 4px 2px; }
  .more { margin-top: 4px; font: 500 15px/20px var(--font-ui); color: var(--tint); padding: 4px 0; }
</style>
