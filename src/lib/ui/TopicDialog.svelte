<script lang="ts">
  // New or edit topic: name, colour and the owner's own summary of what the idea means across its verses. A centred
  // card, as iOS presents a small form.
  import { onMount } from 'svelte'
  import { db } from '../db/client.svelte'
  import { nav } from '../nav.svelte'
  import { tagColor, TAG_COLORS } from '../settings.svelte'
  import type { Tag } from '../types'

  let { tag, onclose, oncreated }: { tag?: Tag; onclose: () => void; oncreated?: (t: Tag) => void } = $props()

  let name = $state(tag?.name ?? '')
  let color = $state(tag?.color ?? TAG_COLORS[0])
  let description = $state(tag?.description ?? '')
  let taken = $state(new Set<string>())
  let field: HTMLInputElement

  onMount(async () => {
    const all = await db.tagsWithCounts()
    taken = new Set(all.filter((t) => t.id !== tag?.id).map((t) => t.name.toLowerCase()))
    // A new topic takes the next colour round, so neighbours in the list differ.
    if (!tag) color = TAG_COLORS[all.length % TAG_COLORS.length]
    if (!tag) field.focus()
  })

  const clash = $derived(taken.has(name.trim().toLowerCase()))

  async function save() {
    if (!name.trim() || clash) return
    if (tag) await db.updateTag({ ...tag, name: name.trim(), color, description: description.trim() })
    else {
      const t = await db.createTag(name.trim(), color)
      if (description.trim()) await db.updateTag({ ...t, description: description.trim() })
      oncreated?.(t)
      nav.push({ kind: 'topic', tagId: t.id })
    }
    onclose()
  }
</script>

<div class="dim" onclick={onclose} aria-hidden="true"></div>
<div class="dialog" role="dialog" aria-label={tag ? 'Edit topic' : 'New topic'}>
  <h2>{tag ? 'Edit Topic' : 'New Topic'}</h2>
  <input bind:this={field} class="field" bind:value={name} placeholder="Name" autocapitalize="words" enterkeyhint="done" onkeydown={(e) => e.key === 'Enter' && save()} />
  {#if clash}<p class="error">You already have a topic called that.</p>{/if}
  <div class="colours">
    {#each TAG_COLORS as c}
      <button class="swatch" class:on={c === color} aria-label="Colour" style:background={tagColor(c)} onclick={() => (color = c)}></button>
    {/each}
  </div>
  <textarea class="field" bind:value={description} placeholder="Summary" rows="3"></textarea>
  <div class="buttons">
    <button onclick={onclose}>Cancel</button>
    <button class="strong" disabled={!name.trim() || clash} onclick={save}>Save</button>
  </div>
</div>

<style>
  .dim { position: fixed; inset: 0; z-index: 50; background: rgba(0, 0, 0, 0.36); animation: fade 0.2s; }
  @keyframes fade { from { opacity: 0; } }
  .dialog {
    position: fixed;
    z-index: 51;
    top: 30%;
    left: 50%;
    width: min(330px, calc(100vw - 40px));
    transform: translate(-50%, -30%);
    padding: 18px 16px 0;
    border-radius: 16px;
    background: var(--bg-elevated);
    box-shadow: var(--shadow);
    animation: pop 0.3s var(--ease-ios);
  }
  @keyframes pop { from { transform: translate(-50%, -30%) scale(1.12); opacity: 0; } }
  h2 { font: var(--t-headline); text-align: center; margin: 0 0 14px; }
  .field { display: block; width: 100%; border: 0; outline: 0; border-radius: 10px; background: var(--fill-3); padding: 11px 12px; font: var(--t-body); resize: none; }
  .error { color: #ff3b30; font: var(--t-footnote); margin: 6px 4px 0; }
  .colours { display: flex; justify-content: space-between; margin: 14px 2px; }
  .swatch { width: 30px; height: 30px; border-radius: 50%; }
  .swatch.on { box-shadow: 0 0 0 2px var(--bg-elevated), 0 0 0 4px var(--label); }
  .buttons { display: flex; margin: 16px -16px 0; box-shadow: 0 -0.5px 0 var(--separator); }
  .buttons button { flex: 1; min-height: 46px; color: var(--tint); font: var(--t-body); }
  .buttons button + button { box-shadow: -0.5px 0 0 var(--separator); }
  .strong { font-weight: 600 !important; }
</style>
