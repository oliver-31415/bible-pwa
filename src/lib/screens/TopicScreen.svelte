<script lang="ts">
  // One topic: the owner's summary of the idea, then its verses (in Bible order or newest first), each card with its
  // note. Share sends the whole topic as text; "+" adds a verse by typing its reference.
  import { onMount } from 'svelte'
  import { Ellipsis, Map as MapIcon, Plus, Share, BookOpen } from '@lucide/svelte'
  import Empty from '../ui/Empty.svelte'
  import Page from '../ui/Page.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Menu from '../ui/Menu.svelte'
  import PassageCard from '../ui/PassageCard.svelte'
  import TopicDialog from '../ui/TopicDialog.svelte'
  import FormSheet from '../ui/FormSheet.svelte'
  import NoteEditor from '../ui/NoteEditor.svelte'
  import { primeKeyboard } from '../keyboard'
  import { db, onChange } from '../db/client.svelte'
  import { nav } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { settings } from '../settings.svelte'
  import { reference } from '../labels'
  import { parseReference, hasChapter } from '../data/reference'
  import { SINGLE_CHAPTER_BOOKS } from '../data/books'
  import { loadAtlas, type Atlas, type Place } from '../atlas/atlas'
  import type { PassageWithTags, Tag } from '../types'

  let { tagId }: { tagId: number } = $props()
  let tag = $state<Tag | null>(null)
  let passages = $state<PassageWithTags[]>([])
  let atlas = $state<Atlas | null>(null)
  let sort = $state<'bible' | 'newest'>('bible')
  let editing = $state(false)
  let adding = $state(false)
  let refField = $state<HTMLInputElement>()
  // Focus moves from the keyboard primer (raised by the + tap) to the field as soon as the form mounts.
  $effect(() => {
    if (adding && refField) refField.focus()
  })
  let refText = $state('')
  let note = $state('')

  async function load() {
    tag = await db.tag(tagId)
    passages = await db.passagesForTag(tagId)
  }
  onMount(() => {
    load()
    loadAtlas().then((a) => (atlas = a)).catch(() => {})
    return onChange(['tags', 'passages', 'passage_tags'], load)
  })

  const sorted = $derived(sort === 'newest' ? [...passages].sort((a, b) => b.passage.createdAt - a.passage.createdAt) : passages)

  /** Located places mentioned in any of this topic's passages, deduplicated and ordered by prominence. */
  const topicPlaces = $derived.by<Place[]>(() => {
    if (!atlas || !passages.length) return []
    const seen = new Map<string, Place>()
    for (const { passage: r } of passages) {
      if (r.book <= 0) continue
      for (const p of atlas.placesIn(r.book, r.chapter, r.verseStart, r.verseEnd)) {
        if (p.located && !seen.has(p.id)) seen.set(p.id, p)
      }
    }
    return [...seen.values()].sort((a, b) => b.rank - a.rank)
  })

  function open(book: number, chapter: number, verse: number, through?: number) {
    reader.jumpTo(book, chapter, verse, true, through)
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
    // "rom 8:10-5" means 8:10 alone rather than a backwards passage.
    const end = Math.max(start, r.verseEnd ?? start)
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
    {#if topicPlaces.length}
      <button class="icon pressable" aria-label="Show places on map" onclick={() => nav.push({ kind: 'atlas', places: topicPlaces.map((p) => p.id), title: tag?.name ?? '' })}><MapIcon size={21} strokeWidth={2} /></button>
    {/if}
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
      <Empty icon={BookOpen} title="No Passages Yet" detail="Tap + to add one, or select verses in the reader and choose this topic." />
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
  <FormSheet title="Add Verse" confirm="Add" canConfirm={!!parsed} onconfirm={addVerse} onclose={() => { adding = false; refText = ''; note = '' }} dirty={() => !!refText.trim() || !!note.trim()}>
    <input class="field" bind:this={refField} bind:value={refText} placeholder="e.g. rom 8:28-30" autocomplete="off" autocapitalize="off" />
    <p class="hint">{parsed ? reference(parsed.book, parsed.chapter, parsed.verse ?? 1, Math.max(parsed.verse ?? 1, parsed.verseEnd ?? 1)) : refText.trim() ? 'Not a reference yet' : 'Book, chapter and verse'}</p>
    <!-- The same editor as notes elsewhere, so references that will link show as you type them. -->
    <NoteEditor bind:text={note} buttons={false} autofocus={false} placeholder="Note (optional)" highlightLinks={settings.value.noteLinks} oncancel={() => {}} onsave={() => {}} />
  </FormSheet>
{/if}

<style>
  .icon { display: grid; place-items: center; width: 40px; height: 44px; color: var(--tint); }
  .body { display: flex; flex-direction: column; gap: 10px; padding: 0 16px; }
  .summary { text-align: left; font: var(--t-body); color: var(--label-2); padding: 0 0 6px; }
</style>
