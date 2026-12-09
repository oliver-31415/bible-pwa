<script lang="ts">
  // Notes and topics for a range of verses: the verses themselves, the topics as tappable capsules (most recently
  // used first, with "New Topic"), and the note. Verses inside an existing passage edit that passage.
  import { onMount } from 'svelte'
  import { Plus, Check } from '@lucide/svelte'
  import Sheet from '../ui/Sheet.svelte'
  import NoteEditor from '../ui/NoteEditor.svelte'
  import { db } from '../db/client.svelte'
  import { nav, type SheetRequest } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { settings, tagColor, TAG_COLORS } from '../settings.svelte'
  import { reference } from '../labels'
  import type { PassageWithTags, Tag, Verse } from '../types'

  let { request, onclose }: { request: Extract<SheetRequest, { kind: 'annotate' }>; onclose: () => void } = $props()
  const r = request
  let sheet: Sheet

  let passage = $state<PassageWithTags | null>(null)
  let start = $state(r.start)
  let end = $state(r.end)
  let tags = $state<Tag[]>([])
  let chosen = $state(new Set<number>())
  let verses = $state<Verse[]>([])
  let loaded = $state(false)
  let newTag = $state<string | null>(null)
  let note = $state('')

  onMount(async () => {
    tags = await db.tagsByRecent()
    let p = r.passageId ? await db.passage(r.passageId) : await db.findPassage(r.book, r.chapter, r.start, r.end)
    if (!p && !r.passageId) {
      // Verses inside one existing passage edit it.
      const around = (await db.overlapping(r.book, r.chapter, r.start, r.end)).filter((x) => x.passage.verseStart <= r.start && x.passage.verseEnd >= r.end)
      if (around.length === 1) p = around[0]
    }
    passage = p
    if (p) {
      start = p.passage.verseStart
      end = p.passage.verseEnd
      chosen = new Set(p.tags.map((t) => t.id))
    }
    note = p?.passage.note ?? ''
    if (reader.translation) verses = await db.range(reader.translation.id, r.book, r.chapter, start, end)
    loaded = true
  })

  function toggle(id: number) {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    chosen = next
  }

  async function addTag() {
    const name = newTag?.trim()
    if (!name) return (newTag = null)
    const tag = await db.createTag(name, TAG_COLORS[tags.length % TAG_COLORS.length])
    if (!tags.some((t) => t.id === tag.id)) tags = [tag, ...tags]
    chosen = new Set([...chosen, tag.id])
    newTag = null
  }

  async function save() {
    await db.savePassage({ id: passage?.passage.id, book: r.book, chapter: r.chapter, verseStart: start, verseEnd: end, note: note.trim() }, [...chosen])
    sheet.dismiss()
  }
  // Something to save: a note, a topic, or a change to an existing passage (emptying it deletes it).
  const canSave = $derived(loaded && (note.trim() !== '' || chosen.size > 0 || !!passage))

  function remove() {
    if (!passage) return
    const id = passage.passage.id
    nav.confirm({
      title: 'Delete note and topics?',
      message: 'The verses stay; only your note and topics on them go.',
      actions: [
        { label: 'Cancel', role: 'cancel' },
        { label: 'Delete', role: 'destructive', run: () => { db.deletePassage(id); sheet.dismiss() } },
      ],
    })
  }
</script>

<Sheet bind:this={sheet} {onclose} full>
  {#snippet header()}
    <div class="top">
      <button class="pressable" onclick={() => sheet.dismiss()}>Cancel</button>
      <h2>{reference(r.book, r.chapter, start, end)}</h2>
      <button class="pressable strong" disabled={!canSave} onclick={save}>Save</button>
    </div>
  {/snippet}
  {#if loaded}
    <div class="body">
      {#if verses.length}
        <p class="verses reading">
          {#each verses as v}{#if verses.length > 1}<sup>{v.verse}</sup>{' '}{/if}{v.text.replace(/\n/g, ' ')}{' '}{/each}
        </p>
      {/if}
      <h3>Topics</h3>
      <div class="chips">
        {#each tags as t (t.id)}
          <button class="chip pressable" class:on={chosen.has(t.id)} onclick={() => toggle(t.id)}>
            {#if chosen.has(t.id)}<Check size={15} strokeWidth={2.8} />{:else}<span class="dot" style:background={tagColor(t.color)}></span>{/if}
            {t.name}
          </button>
        {/each}
        {#if newTag == null}
          <button class="chip add pressable" onclick={() => (newTag = '')}><Plus size={15} strokeWidth={2.6} />New Topic</button>
        {:else}
          <input
            class="chip input"
            bind:value={newTag}
            placeholder="Topic name"
            autocapitalize="words"
            enterkeyhint="done"
            onkeydown={(e) => e.key === 'Enter' && addTag()}
            onblur={addTag}
          />
        {/if}
      </div>
      <h3>Note</h3>
      <NoteEditor
        initial={passage?.passage.note ?? ''}
        bind:text={note}
        buttons={false}
        large
        autofocus={!!r.focusNote}
        highlightLinks={settings.value.noteLinks}
        oncancel={() => sheet.dismiss()}
        onsave={save}
      />
      {#if passage}<button class="delete pressable" onclick={remove}>Delete Note and Topics</button>{/if}
    </div>
  {/if}
</Sheet>

<style>
  .top { display: flex; align-items: center; gap: 8px; padding: 0 16px 8px; min-height: 44px; }
  .top h2 { flex: 1; text-align: center; font: var(--t-headline); margin: 0; }
  .top button { min-width: 64px; min-height: 44px; font: var(--t-body); color: var(--tint); text-align: left; }
  .top button:last-child { text-align: right; }
  .strong { font-weight: 600 !important; }
  .delete { display: block; width: 100%; margin-top: 24px; padding: 12px 16px; border-radius: var(--r-group); background: var(--cell); color: #ff3b30; font: var(--t-body); text-align: center; }
  .body { padding: 4px 20px 32px; }
  .verses { margin: 0 0 18px; font-size: 17px; line-height: 1.5; color: var(--label-2); }
  sup { font: 500 0.6em/1 var(--font-ui); }
  h3 { font: var(--t-footnote); text-transform: uppercase; letter-spacing: 0.02em; color: var(--label-2); margin: 0 0 8px; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 22px; }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 34px;
    padding: 0 14px;
    border-radius: 17px;
    background: var(--fill-3);
    font: 500 15px/20px var(--font-ui);
    color: var(--label);
  }
  .chip.on { background: color-mix(in srgb, var(--tint) 22%, transparent); color: var(--tint); }
  .chip.add { color: var(--tint); }
  .chip.input { border: 0; outline: 2px solid var(--tint); min-width: 140px; }
  .dot { width: 9px; height: 9px; border-radius: 50%; }
</style>
