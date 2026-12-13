<script lang="ts" module>
  export interface FilterChoice {
    label: string
    checked?: boolean
    /** Opens something more (a sheet) rather than choosing: set apart below a line, with a chevron. */
    more?: boolean
    run: () => void
  }
</script>

<script lang="ts">
  // A filter pill and its dropdown: a solid rounded panel that drops from under the pill, at least as wide as it,
  // with the current choice tinted and ticked on the right. The pill names itself until set, then shows its value.
  import { Check, ChevronDown, ChevronRight } from '@lucide/svelte'

  let { label, title, on = false, items }: { label: string; title: string; on?: boolean; items: FilterChoice[] } = $props()

  let open = $state(false)
  let pill: HTMLButtonElement
  let pos = $state({ top: 0, left: 0, width: 0, room: 0 })

  function toggle() {
    const r = pill.getBoundingClientRect()
    const width = Math.min(innerWidth - 24, Math.max(r.width, 220))
    pos = { top: r.bottom + 8, left: Math.max(12, Math.min(r.left, innerWidth - width - 12)), width, room: Math.max(160, innerHeight - r.bottom - 24) }
    open = !open
  }

  /** On <body>, so a blurred bar above can't become the panel's containing block. */
  function portal(node: HTMLElement) {
    document.body.append(node)
    return { destroy: () => node.remove() }
  }

  function choose(item: FilterChoice) {
    open = false
    item.run()
  }
</script>

<svelte:window onkeydown={(e) => open && e.key === 'Escape' && (open = false)} onresize={() => (open = false)} />

<button class="pill pressable" class:on class:open bind:this={pill} aria-label={title} aria-haspopup="listbox" aria-expanded={open} onclick={toggle}>
  <span class="text">{label}</span>
  <span class="chev"><ChevronDown size={14} strokeWidth={2.4} /></span>
</button>

{#if open}
  <div class="veil" use:portal onclick={() => (open = false)} aria-hidden="true"></div>
  <div class="panel" use:portal role="listbox" aria-label={title} style:top="{pos.top}px" style:left="{pos.left}px" style:width="{pos.width}px" style:max-height="{pos.room}px">
    {#each items as item (item.label)}
      {#if item.more}<div class="rule" role="presentation"></div>{/if}
      <button role="option" aria-selected={!!item.checked} class="row" class:checked={item.checked} onclick={() => choose(item)}>
        <span class="row-label">{item.label}</span>
        {#if item.checked}<Check size={18} strokeWidth={2.6} />{:else if item.more}<ChevronRight size={18} strokeWidth={2.2} />{/if}
      </button>
    {/each}
  </div>
{/if}

<style>
  /*
   * Each pill takes the room its label needs and an even share of the rest, so a row of them fills the width. Labels
   * are never cut short: on a narrow phone with long choices the row scrolls instead.
   */
  .pill {
    flex: 1 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 3px;
    height: 34px;
    padding: 0 8px 0 11px;
    border-radius: 999px;
    background: var(--fill-2);
    color: var(--label);
    font: 500 15px/20px var(--font-ui);
    white-space: nowrap;
    --ink: var(--tint);
    transition: background 0.2s;
  }
  :global([data-theme='dark']) .pill,
  :global([data-theme='dark']) .panel { --ink: color-mix(in srgb, var(--tint) 65%, white); }
  .text { overflow: hidden; text-overflow: ellipsis; }
  .pill.on { background: color-mix(in srgb, var(--tint) 16%, transparent); color: var(--ink); }
  .chev { display: grid; flex: none; opacity: 0.7; transition: transform 0.25s var(--ease-ios); }
  .pill.open .chev { transform: rotate(180deg); }

  .veil { position: fixed; inset: 0; z-index: 60; touch-action: none; }
  .panel {
    position: fixed;
    z-index: 61;
    box-sizing: border-box;
    padding: 6px;
    border-radius: 16px;
    overflow: hidden auto;
    overscroll-behavior: contain;
    background: var(--bg-elevated);
    box-shadow: 0 0 0 0.5px var(--separator), 0 14px 36px rgba(0, 0, 0, 0.18), 0 3px 8px rgba(0, 0, 0, 0.08);
    --ink: var(--tint);
    transform-origin: top center;
    animation: drop 0.2s var(--ease-ios);
  }
  :global([data-theme='dark']) .panel { box-shadow: 0 0 0 0.5px var(--separator), 0 14px 36px rgba(0, 0, 0, 0.55); }
  @keyframes drop {
    from { opacity: 0; transform: translateY(-6px) scale(0.97); }
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border-radius: 10px;
    font: var(--t-body);
    color: var(--label);
    text-align: left;
  }
  .row:active { background: var(--fill-2); }
  .row-label { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row.checked { color: var(--ink); font-weight: 600; background: color-mix(in srgb, var(--tint) 10%, transparent); }
  .row :global(svg) { flex: none; }
  .row:not(.checked) :global(svg) { color: var(--label-3); }
  .rule { height: 0.5px; margin: 6px 12px; background: var(--separator); }
</style>
