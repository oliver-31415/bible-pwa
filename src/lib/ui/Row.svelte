<script lang="ts">
  // A table cell: optional leading icon, a title with optional subtitle, and trailing content (a value, a switch, a
  // checkmark, or a disclosure chevron when it navigates).
  import type { Snippet } from 'svelte'
  import { ChevronRight } from '@lucide/svelte'

  let {
    title,
    subtitle,
    value,
    leading,
    trailing,
    chevron = false,
    destructive = false,
    tinted = false,
    onclick,
  }: {
    title: string
    subtitle?: string
    value?: string
    leading?: Snippet
    trailing?: Snippet
    chevron?: boolean
    destructive?: boolean
    tinted?: boolean
    onclick?: () => void
  } = $props()
</script>

<!-- A tappable row is a full-cell button under its content, so trailing controls (a ⋯ menu) aren't buttons inside a
     button, and pressing one doesn't highlight the row. -->
<div class="cell" class:tap={!!onclick} style:--inset={leading ? '58px' : '16px'}>
  {#if onclick}<button class="hit row-press" aria-label={subtitle ? `${title}, ${subtitle}` : title} {onclick}></button>{/if}
  {#if leading}<span class="lead">{@render leading()}</span>{/if}
  <span class="text" aria-hidden={onclick ? 'true' : undefined}>
    <span class="title" class:destructive class:tinted>{title}</span>
    {#if subtitle}<span class="sub">{subtitle}</span>{/if}
  </span>
  {#if value}<span class="value">{value}</span>{/if}
  {#if trailing}<span class="trail">{@render trailing()}</span>{/if}
  {#if chevron}<ChevronRight size={18} strokeWidth={2.4} class="chev" />{/if}
</div>

<style>
  .cell {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 44px;
    padding: 10px 16px;
    text-align: left;
    background: var(--cell);
  }
  .hit { position: absolute; inset: 0; }
  .tap > :not(.hit) { position: relative; pointer-events: none; }
  .tap .trail :global(button) { pointer-events: auto; }
  /* Trailing marks share one 44 pt column, so a checkmark and a ⋯ line up down the group. */
  .trail { display: flex; align-items: center; margin-right: -12px; }
  .trail > :global(*) { min-width: 44px; }
  /* A switch keeps the cell's own inset, lining up with the other controls in its group. */
  .trail:has(> :global(.switch)) { margin-right: 0; }
  .lead {
    display: grid;
    place-items: center;
    width: 30px;
    flex: none;
    color: var(--tint);
  }
  .text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .title { font: var(--t-body); }
  .title.destructive { color: var(--red); }
  .title.tinted { color: var(--tint); }
  .sub { font: var(--t-footnote); color: var(--label-2); }
  .value { font: var(--t-body); color: var(--label-2); }
  :global(.chev) { color: var(--label-3); flex: none; }
</style>
