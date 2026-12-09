<script lang="ts">
  // New or edit topic: name, colour, and the owner's own summary of what the idea means across its verses.
  import { onMount } from 'svelte'
  import FormSheet from './FormSheet.svelte'
  import { db } from '../db/client.svelte'
  import { nav } from '../nav.svelte'
  import { tagColor, TAG_COLORS, colourName } from '../settings.svelte'
  import type { Tag } from '../types'

  let { tag, onclose }: { tag?: Tag; onclose: () => void } = $props()

  let name = $state(tag?.name ?? '')
  let color = $state(tag?.color ?? TAG_COLORS[0])
  let description = $state(tag?.description ?? '')
  let taken = $state(new Set<string>())
  let field: HTMLInputElement

  onMount(async () => {
    // Synchronously, while the keyboard primed by the opening tap is still up.
    if (!tag) field.focus()
    const all = await db.tagsWithCounts()
    taken = new Set(all.filter((t) => t.id !== tag?.id).map((t) => t.name.toLowerCase()))
    // A new topic takes the next colour round, so neighbours in the list differ.
    if (!tag) color = TAG_COLORS[all.length % TAG_COLORS.length]
  })

  const clash = $derived(taken.has(name.trim().toLowerCase()))

  async function save() {
    if (tag) await db.updateTag({ ...tag, name: name.trim(), color, description: description.trim() })
    else {
      const t = await db.createTag(name.trim(), color)
      if (description.trim()) await db.updateTag({ ...t, description: description.trim() })
      nav.push({ kind: 'topic', tagId: t.id })
    }
  }
</script>

<FormSheet title={tag ? 'Edit Topic' : 'New Topic'} confirm={tag ? 'Save' : 'Done'} canConfirm={!!name.trim() && !clash} onconfirm={save} {onclose} dirty={() => name.trim() !== (tag?.name ?? '') || description.trim() !== (tag?.description ?? '').trim() || (!!tag && color !== tag.color)}>
  <input bind:this={field} class="field" bind:value={name} placeholder="Name" autocapitalize="words" enterkeyhint="done" onkeydown={(e) => e.key === 'Enter' && field.blur()} />
  {#if clash}<p class="hint error">You already have a topic called that.</p>{/if}
  <div class="colours">
    {#each TAG_COLORS as c}
      <button class="swatch" class:on={c === color} aria-label={colourName(c)} aria-pressed={c === color} style:background={tagColor(c)} onclick={() => (color = c)}></button>
    {/each}
  </div>
  <textarea class="field" bind:value={description} placeholder="Summary" rows="4"></textarea>
</FormSheet>

<style>
  .error { color: var(--red) !important; }
  .colours { display: flex; justify-content: space-between; padding: 14px 16px; border-radius: var(--r-group); background: var(--cell); }
  .swatch { width: 30px; height: 30px; border-radius: 50%; }
  .swatch.on { box-shadow: 0 0 0 2px var(--cell), 0 0 0 4px var(--label); }
</style>
