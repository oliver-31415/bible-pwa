<script lang="ts">
  // The owner's note with each reference it names as a link to that verse (when links in notes are on).
  import { findNoteLinks } from '../data/noteLinks'
  import type { FoundReference } from '../types'

  let { text, links = true, onopen }: { text: string; links?: boolean; onopen?: (r: FoundReference) => void } = $props()

  const parts = $derived.by(() => {
    if (!links || !onopen) return [{ text, ref: null as FoundReference | null }]
    const out: { text: string; ref: FoundReference | null }[] = []
    let at = 0
    for (const r of findNoteLinks(text)) {
      if (r.start > at) out.push({ text: text.slice(at, r.start), ref: null })
      out.push({ text: text.slice(r.start, r.end), ref: r })
      at = r.end
    }
    out.push({ text: text.slice(at), ref: null })
    return out
  })
</script>

<span class="note">{#each parts as p}{#if p.ref}{@const r = p.ref}<button class="link" onclick={(e) => { e.stopPropagation(); onopen?.(r) }}>{p.text}</button>{:else}{p.text}{/if}{/each}</span>

<style>
  .note { white-space: pre-wrap; }
  .link { color: var(--tint); font: inherit; display: inline; }
</style>
