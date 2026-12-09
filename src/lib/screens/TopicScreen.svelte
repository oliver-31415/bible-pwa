<script lang="ts">
  // One topic: the owner's summary of the idea, then its verses (in Bible order or newest first), each card with its
  // note. Share sends the whole topic as text; "+" adds a verse by typing its reference.
  import { onMount } from 'svelte'
  import { Ellipsis, Plus, Share } from '@lucide/svelte'
  import Page from '../ui/Page.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Menu from '../ui/Menu.svelte'
  import PassageCard from '../ui/PassageCard.svelte'
  import TopicDialog from '../ui/TopicDialog.svelte'
  import FormSheet from '../ui/FormSheet.svelte'
  import { primeKeyboard } from '../keyboard'
  import { db, onChange } from '../db/client.svelte'
  import { nav } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { settings } from '../settings.svelte'
  import { reference } from '../labels'
  import { parseReference, hasChapter } from '../data/reference'
  import { SINGLE_CHAPTER_BOOKS } from '../data/books'
  import { findNoteLinks } from '../data/noteLinks'
  import type { PassageWithTags, Tag } from '../types'

  let { tagId }: { tagId: number } = $props()
  let tag = $state<Tag | null>(null)
  let passages = $state<PassageWithTags[]>([])
  let sort = $state<'bible' | 'newest'>('bible')
  let editing = $state(false)
  let adding = $state(false)
  let refText = $state('')
  let note = $state('')

  async function load() {
    tag = await db.tag(tagId)
    passages = await db.passagesForTag(tagId)
  }
  onMount(() => {
    load()
    return onChange(['tags', 'passages', 'passage_tags'], load)
  })

  const sorted = $derived(sort === 'newest' ? [...passages].sort((a, b) => b.passage.createdAt - a.passage.createdAt) : passages)

  function open(book: number, chapter: number, verse: number) {
    reader.jumpTo(book, chapter, verse)
    nav.home()
  }

  async function share() {
    const t = reader.translation
    let text = tag?.name ?? ''
    if (tag?.description.trim()) text += `\n${tag.description}`
    // Fetched together, so the share sheet opens while the tap still counts.
    const texts = await Promise.all(sorted.map(({ passage: r }) => (t && r.book ? db.range(t.id, r.book, r.chapter, r.verseStart, r.verseEnd) : Promise.resolve([]))))
    sorted.forEach(({ passage: r }, i) => {
      if (r.book === 0) {
        text += `\n\n${r.note}`
        return
      }
      const verses = texts[i]
      text += `\n\n${reference(r.book, r.chapter, r.verseStart, r.verseEnd)}${t ? ` (${t.abbreviation})` : ''}\n`
      text += verses.map((v) => (verses.length > 1 ? `${v.verse} ${v.text}` : v.text)).join(' ').replace(/\n/g, ' ')
      if (r.note.trim()) text += `\nNote: ${r.note}`
    })
    try {
      await navigator.share({ title: tag?.name, text: text.trim() })
    } catch {
      // Cancelled.
    }
  }

  function remove() {
    nav.confirm({
      title: `Delete “${tag?.name}”?`,
      message: 'Its verses stay, with any notes on them.',
      actions: [
        { label: 'Cancel', role: 'cancel' },
        { label: 'Delete', role: 'destructive', run: async () => { await db.deleteTag(tagId); nav.pop() } },
      ],
    })
  }

  function removeFromTopic(p: PassageWithTags) {
    nav.confirm({
      title: 'Remove from topic?',
      actions: [
        { label: 'Cancel', role: 'cancel' },
        { label: 'Remove', role: 'destructive', run: () => db.savePassage(p.passage, p.tags.filter((t) => t.id !== tagId).map((t) => t.id)) },
      ],
    })
  }

  // Adds a verse straight to this topic; an existing passage on the same verses gets the topic (and note) instead.
  const parsed = $derived(hasChapter(refText) ? parseReference(refText, (b) => SINGLE_CHAPTER_BOOKS.has(b)) : null)
  async function addVerse() {
    const r = parsed
    if (!r) return
    const start = r.verse ?? 1
    const end = r.verseEnd ?? start
    const existing = await db.findPassage(r.book, r.chapter, start, end)
    const tags = new Set([...(existing?.tags.map((t) => t.id) ?? []), tagId])
    // The typed note joins an existing one, but not again if it's already there.
    const add = note.trim()
    const had = existing?.passage.note.trim() ?? ''
    const text = !add || had.includes(add) ? had || add : [had, add].filter(Boolean).join('\n')
    await db.savePassage({ id: existing?.passage.id, book: r.book, chapter: r.chapter, verseStart: start, verseEnd: end, note: text }, [...tags])
    refText = ''
    note = ''
  }
</script>

<Page grouped title={tag?.name ?? ''} subtitle={passages.length ? `${passages.length} passage${passages.length === 1 ? '' : 's'}` : undefined}>
  {#snippet actions()}
    <button class="icon pressable" aria-label="Share topic" disabled={!passages.length} onclick={share}><Share size={21} strokeWidth={2} /></button>
    <button class="icon pressable" aria-label="Add verse" onclick={() => { primeKeyboard(); adding = true }}><Plus size={25} strokeWidth={2.2} /></button>
    <Menu
      label="More"
      items={[
        { label: 'Edit Topic', run: () => (editing = true) },
        { label: 'Delete Topic', destructive: true, run: remove },
      ]}
    ><Ellipsis size={22} strokeWidth={2} /></Menu>
  {/snippet}

  <div class="body">
    {#if tag?.description.trim()}
      <button class="summary" onclick={() => (editing = true)}>{tag.description}</button>
    {/if}
    {#if passages.length > 1}
      <Segmented options={['bible', 'newest'] as const} value={sort} label={(s) => (s === 'bible' ? 'Bible Order' : 'Newest')} onchange={(s) => (sort = s)} />
    {/if}
    {#if passages.length === 0}
      <div class="empty"><h3>No passages yet</h3><p>Tap + to add one, or select verses in the reader and choose this topic.</p></div>
    {/if}
    {#each sorted as p (p.passage.id)}
      <PassageCard
        {p}
        hideTagId={tagId}
        onopen={open}
        menu={[
          ...(p.passage.book ? [{ label: 'Edit Note and Topics', run: () => nav.open({ kind: 'annotate', book: p.passage.book, chapter: p.passage.chapter, start: p.passage.verseStart, end: p.passage.verseEnd, passageId: p.passage.id }) }] : []),
          { label: 'Remove from Topic', destructive: true, run: () => removeFromTopic(p) },
        ]}
      />
    {/each}
  </div>
</Page>

{#if editing && tag}<TopicDialog {tag} onclose={() => (editing = false)} />{/if}

{#if adding}
  <FormSheet title="Add Verse" confirm="Add" canConfirm={!!parsed} onconfirm={addVerse} onclose={() => (adding = false)} dirty={() => !!refText.trim() || !!note.trim()}>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="field" bind:value={refText} placeholder="e.g. rom 8:28-30" autofocus autocomplete="off" autocapitalize="off" />
    <p class="hint">{parsed ? reference(parsed.book, parsed.chapter, parsed.verse ?? 1, parsed.verseEnd ?? parsed.verse ?? 1) : refText.trim() ? 'Not a reference yet' : 'Book, chapter and verse'}</p>
    <textarea class="field" bind:value={note} placeholder="Note (optional)" rows="3"></textarea>
    {#if settings.value.noteLinks && findNoteLinks(note).length}<p class="hint">References in the note will link.</p>{/if}
  </FormSheet>
{/if}

<style>
  .icon { display: grid; place-items: center; width: 40px; height: 44px; color: var(--tint); }
  .body { display: flex; flex-direction: column; gap: 10px; padding: 0 16px; }
  .summary { text-align: left; font: var(--t-body); color: var(--label-2); padding: 0 0 6px; }
  .empty { text-align: center; padding: 50px 24px; color: var(--label-2); }
  .empty h3 { font: var(--t-title3); color: var(--label); margin: 0 0 6px; }
  .empty p { margin: 0; font: var(--t-subhead); }
</style>
