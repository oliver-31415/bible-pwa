<script lang="ts">
  // The same verses in every imported translation, each with its own footnotes underneath: they often say why the
  // wordings differ ("Or you, your body is dead…"). Verses and footnotes load together, so nothing pops in.
  import { onMount } from 'svelte'
  import Sheet from '../ui/Sheet.svelte'
  import { db } from '../db/client.svelte'
  import { reader } from '../reader.svelte'
  import { settings } from '../settings.svelte'
  import { reference } from '../labels'
  import { footnoteLead, sanitize } from '../rich'
  import type { SheetRequest } from '../nav.svelte'
  import { FOOTNOTE, type Translation, type Verse, type VerseMark } from '../types'

  let { request, onclose }: { request: Extract<SheetRequest, { kind: 'compare' }>; onclose: () => void } = $props()
  const r = request
  let rows = $state<{ t: Translation; verses: Verse[]; notes: VerseMark[] }[] | null>(null)

  onMount(async () => {
    const list = reader.translations ?? []
    const [texts, marks] = await Promise.all([
      Promise.all(list.map((t) => db.range(t.id, r.book, r.chapter, r.start, r.end))),
      db.marks(r.book, r.chapter * 1000 + r.start, r.chapter * 1000 + r.end),
    ])
    rows = list.map((t, i) => ({ t, verses: texts[i], notes: marks.filter((m) => m.kind === FOOTNOTE && m.translationId === t.id) }))
  })

  // Links stripped: a footnote's rare reference isn't worth a tap target here. Its italics (the alternative wording) stay.
  const plain = (html: string) => sanitize(html.replace(footnoteLead, '')).replace(/<\/?a\b[^>]*>/g, '')
</script>

<Sheet {onclose}>
  {#snippet header()}<h2>{reference(r.book, r.chapter, r.start, r.end)}</h2>{/snippet}
  <div class="body">
    {#if rows}
      {#each rows as row (row.t.id)}
        <section>
          <h3>{row.t.abbreviation}</h3>
          {#if row.verses.length === 0}
            <p class="secondary">Not in this translation.</p>
          {:else}
            <p class="text reading" style:font-size="{18 * settings.value.textScale}px">
              {#each row.verses as v}{#if row.verses.length > 1}<sup>{v.verse}</sup>{' '}{/if}{v.text.replace(/\n/g, ' ')}{' '}{/each}
            </p>
          {/if}
          {#each row.notes as m (m.id)}
            <p class="fn reading">{#if r.start !== r.end}v{m.pos % 1000}&ensp;{/if}{#if m.phrase.trim()}{m.phrase}: {/if}{@html plain(m.html)}</p>
          {/each}
        </section>
      {/each}
    {/if}
  </div>
</Sheet>

<style>
  h2 { font: var(--t-title2); margin: 0; padding: 0 20px 8px; }
  .body { padding: 4px 20px 28px; display: flex; flex-direction: column; gap: 22px; }
  h3 { font: 600 13px/18px var(--font-ui); letter-spacing: 0.08em; color: var(--tint); margin: 0 0 6px; }
  .text { margin: 0; line-height: 1.55; }
  sup { font: 500 0.6em/1 var(--font-ui); color: var(--label-2); }
  .fn { margin: 6px 0 0; font-size: 15px; line-height: 1.4; color: var(--label-2); }
</style>
