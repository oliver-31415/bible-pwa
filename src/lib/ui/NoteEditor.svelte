<script lang="ts">
  // Writes or edits a note where it's read. A quiet filled box, no outline; references the app recognises turn the
  // link colour as you type (a mirrored layer behind a transparent textarea), so you know they'll link.
  import { onMount } from 'svelte'
  import { findNoteLinks } from '../data/noteLinks'

  let {
    initial = '',
    startText = initial,
    onsave,
    oncancel,
    extraLabel,
    onextra,
    highlightLinks = true,
    large = false,
    placeholder = 'Note',
    allowEmpty = false,
    autofocus = true,
    buttons = true,
    text = $bindable(startText),
  }: {
    initial?: string
    /** Starting content when different from the saved `initial` text (e.g. seeded from a word card). */
    startText?: string
    onsave: (text: string) => void
    oncancel: () => void
    extraLabel?: string
    onextra?: () => void
    highlightLinks?: boolean
    /** The size the saved note is shown at, so it doesn't reflow when editing starts. */
    large?: boolean
    placeholder?: string
    /** Saving an empty note is meaningful (topics alone, or deleting a note). */
    allowEmpty?: boolean
    autofocus?: boolean
    /** False where the form's own bar holds Cancel and Save (a sheet). */
    buttons?: boolean
    text?: string
  } = $props()
  let area: HTMLTextAreaElement
  let mirror: HTMLDivElement

  const segments = $derived.by(() => {
    if (!highlightLinks) return [{ text, link: false }]
    const out: { text: string; link: boolean }[] = []
    let at = 0
    for (const r of findNoteLinks(text)) {
      if (r.start > at) out.push({ text: text.slice(at, r.start), link: false })
      out.push({ text: text.slice(r.start, r.end), link: true })
      at = r.end
    }
    out.push({ text: text.slice(at), link: false })
    return out
  })

  function grow() {
    area.style.height = 'auto'
    area.style.height = `${Math.max(area.scrollHeight, large ? 76 : 64)}px`
    mirror.scrollTop = area.scrollTop
  }

  // Also when the text is replaced from outside (the sheet switching passages), not only as it's typed.
  $effect(() => {
    void text
    if (area) grow()
  })

  onMount(() => {
    grow()
    if (!autofocus) return
    area.focus({ preventScroll: true })
    area.setSelectionRange(text.length, text.length)
  })

  // Saving an empty new note would do nothing; emptying an existing one deletes it.
  const canSave = $derived(allowEmpty || initial.trim() !== '' || text.trim() !== '')
</script>

<!-- data-dirty keeps an update from reloading the app over unsaved text (see updates.ts). -->
<div class="editor" class:large data-dirty={text !== initial || undefined}>
  <div class="field">
    <div class="mirror" bind:this={mirror} aria-hidden="true">{#each segments as s}{#if s.link}<span class="link">{s.text}</span>{:else}{s.text}{/if}{/each}{'​'}</div>
    <textarea
      bind:this={area}
      bind:value={text}
      oninput={grow}
      onscroll={() => (mirror.scrollTop = area.scrollTop)}
      {placeholder}
      autocapitalize="sentences"
      rows="2"
    ></textarea>
  </div>
  {#if buttons}<div class="buttons">
    {#if extraLabel}<button class="pressable tint" onclick={onextra}>{extraLabel}</button>{/if}
    <span class="spacer"></span>
    <button class="pressable tint" onclick={oncancel}>Cancel</button>
    <button class="pressable tint strong" disabled={!canSave} onclick={() => onsave(text.trim())}>Save</button>
  </div>{/if}
</div>

<style>
  .editor { display: flex; flex-direction: column; gap: 6px; }
  .field { position: relative; border-radius: 12px; background: var(--fill-3); }
  /* 16 px at least: iOS zooms the page into any field set smaller when it's focused. */
  .mirror, textarea {
    font: 400 16px/21px var(--font-ui);
    margin: 0;
    padding: 10px 12px;
    white-space: pre-wrap;
    word-wrap: break-word;
    overflow-wrap: anywhere;
  }
  .large .mirror, .large textarea { font: var(--t-body); line-height: 23px; }
  .mirror {
    position: absolute;
    inset: 0;
    color: var(--label);
    overflow: hidden;
    pointer-events: none;
  }
  .mirror .link { color: var(--tint); }
  textarea {
    position: relative;
    display: block;
    width: 100%;
    resize: none;
    border: 0;
    outline: none;
    background: transparent;
    color: transparent;
    caret-color: var(--tint);
    -webkit-text-fill-color: transparent;
  }
  textarea::placeholder { color: var(--label-3); -webkit-text-fill-color: var(--label-3); }
  .buttons { display: flex; align-items: center; gap: 18px; padding: 2px 2px 0; }
  .buttons button { font: var(--t-body); padding: 6px 0; }
  .strong { font-weight: 600 !important; }
  .spacer { flex: 1; }
</style>
