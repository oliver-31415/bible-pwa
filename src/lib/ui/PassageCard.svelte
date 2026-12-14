<script lang="ts">
  // A passage with its verses in the current translation, its topics and its note. The note is edited right on the
  // card by tapping it; references in it link to their verses. On the Notes tab the owner's words lead and the
  // scripture follows, shorter. A note on its own (no verses) has nothing to open.
  import { Ellipsis } from '@lucide/svelte'
  import { draftFor } from '../drafts'
  import NoteEditor from './NoteEditor.svelte'
  import LinkedNote from './LinkedNote.svelte'
  import Menu, { type MenuItem } from './Menu.svelte'
  import { db } from '../db/client.svelte'
  import { nav } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { settings, tagColor } from '../settings.svelte'
  import { passageLabel } from '../labels'
  import type { PassageWithTags, Verse } from '../types'

  let {
    p,
    noteFirst = false,
    hideTagId,
    menu,
    onopen,
  }: {
    p: PassageWithTags
    noteFirst?: boolean
    /** The topic being viewed, so its own label isn't repeated on every card. */
    hideTagId?: number
    /** Extra menu items; Notes cards get edit-topics and delete by default. */
    menu?: MenuItem[]
    /** Opens a place in the reader, lighting its verses up to [through]. */
    onopen: (book: number, chapter: number, verse: number, through?: number) => void
  } = $props()

  const range = $derived(p.passage)
  const free = $derived(range.book === 0)
  let verses = $state<Verse[]>([])
  let editing = $state(false)

  $effect(() => {
    const t = reader.translation
    if (!t || free) return
    db.range(t.id, range.book, range.chapter, range.verseStart, range.verseEnd).then((v) => (verses = v))
  })

  const items = $derived<MenuItem[]>(
    menu ?? [
      ...(free ? [] : [{ label: 'Edit Topics', run: () => nav.open({ kind: 'annotate', book: range.book, chapter: range.chapter, start: range.verseStart, end: range.verseEnd, passageId: range.id }) }]),
      {
        label: 'Delete Note',
        destructive: true,
        run: () =>
          nav.confirm({
            title: 'Delete note?',
            actions: [
              { label: 'Cancel', role: 'cancel' },
              // Emptying the note removes it; a passage still in a topic keeps its place there.
              { label: 'Delete', role: 'destructive', run: () => db.updateNote(range.id, '') },
            ],
          }),
      },
    ],
  )

  const tags = $derived(p.tags.filter((t) => t.id !== hideTagId))
</script>

<article class="card" class:free>
  <header>
    <button class="ref" disabled={free} onclick={() => onopen(range.book, range.chapter, range.verseStart, range.verseEnd)}>{passageLabel(range)}</button>
    <Menu items={items} label="More"><Ellipsis size={20} strokeWidth={2.2} /></Menu>
  </header>
  {#if noteFirst}
    {#if editing}
      <NoteEditor initial={range.note} draft={draftFor({ book: range.book, chapter: range.chapter, start: range.verseStart, end: range.verseEnd, passageId: range.id })} large highlightLinks={settings.value.noteLinks} oncancel={() => (editing = false)} onsave={(t) => { editing = false; db.updateNote(range.id, t) }} />
    {:else if range.note.trim()}
      <div class="note" role="button" tabindex="0" onclick={() => (editing = true)} onkeydown={() => {}}>
        <LinkedNote text={range.note} links={settings.value.noteLinks} onopen={(r) => onopen(r.book, r.chapter, r.verseStart || 1, r.verseEnd || undefined)} />
      </div>
    {/if}
  {/if}
  {#if verses.length}
    <!-- Verse numbers small and raised in the UI face, as in the reader, so they don't read as part of the text. -->
    <p class="scripture reading" class:short={noteFirst} role="presentation" onclick={() => !free && onopen(range.book, range.chapter, range.verseStart, range.verseEnd)}>
      {#each verses as v}{#if verses.length > 1}<sup>{v.verse}</sup>{' '}{/if}{v.text.replace(/\n/g, ' ')}{' '}{/each}
    </p>
  {/if}
  {#if !noteFirst}
    {#if editing}
      <NoteEditor initial={range.note} draft={draftFor({ book: range.book, chapter: range.chapter, start: range.verseStart, end: range.verseEnd, passageId: range.id })} highlightLinks={settings.value.noteLinks} oncancel={() => (editing = false)} onsave={(t) => { editing = false; db.updateNote(range.id, t) }} />
    {:else if range.note.trim()}
      <div class="note small" role="button" tabindex="0" onclick={() => (editing = true)} onkeydown={() => {}}>
        <LinkedNote text={range.note} links={settings.value.noteLinks} onopen={(r) => onopen(r.book, r.chapter, r.verseStart || 1, r.verseEnd || undefined)} />
      </div>
    {/if}
  {/if}
  {#if tags.length}
    <div class="topics">
      {#each tags as t (t.id)}
        <span class="topic"><span class="dot" style:background={tagColor(t.color)}></span>{t.name}</span>
      {/each}
    </div>
  {/if}
</article>

<style>
  .card { background: var(--cell); border-radius: var(--r-card); padding: 8px 8px 14px 16px; display: flex; flex-direction: column; gap: 6px; }
  header { display: flex; align-items: center; justify-content: space-between; margin-bottom: -4px; }
  .ref { font: var(--t-subhead); font-weight: 600; color: var(--tint); text-align: left; padding: 6px 0; }
  .free .ref { color: var(--label-2); }
  .ref:disabled { opacity: 1; }
  .note { font: var(--t-body); line-height: 23px; padding-right: 8px; }
  .note.small { font: var(--t-subhead); line-height: 21px; color: var(--label-2); }
  .scripture { margin: 0; padding-right: 8px; font-size: 17px; line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 8; -webkit-box-orient: vertical; overflow: hidden; }
  .scripture sup { font: 500 0.6em/1 var(--font-ui); color: var(--label-2); }
  .scripture.short { font-size: 15px; color: var(--label-2); -webkit-line-clamp: 3; }
  .topics { display: flex; flex-wrap: wrap; gap: 4px 14px; }
  .topic { display: inline-flex; align-items: center; gap: 6px; font: 500 14px/20px var(--font-ui); color: var(--label-2); }
  .dot { width: 8px; height: 8px; border-radius: 50%; }
</style>
