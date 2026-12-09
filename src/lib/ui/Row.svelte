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

<svelte:element
  this={onclick ? 'button' : 'div'}
  class="cell"
  class:tap={!!onclick}
  style:--inset={leading ? '58px' : '16px'}
  onclick={onclick}
  role={onclick ? 'button' : undefined}
>
  {#if leading}<span class="lead">{@render leading()}</span>{/if}
  <span class="text">
    <span class="title" class:destructive class:tinted>{title}</span>
    {#if subtitle}<span class="sub">{subtitle}</span>{/if}
  </span>
  {#if value}<span class="value">{value}</span>{/if}
  {@render trailing?.()}
  {#if chevron}<ChevronRight size={18} strokeWidth={2.4} class="chev" />{/if}
</svelte:element>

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
  .tap:active { background: var(--fill-3); }
  .lead {
    display: grid;
    place-items: center;
    width: 30px;
    flex: none;
    color: var(--tint);
  }
  .text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .title { font: var(--t-body); }
  .title.destructive { color: #ff3b30; }
  .title.tinted { color: var(--tint); }
  .sub { font: var(--t-footnote); color: var(--label-2); }
  .value { font: var(--t-body); color: var(--label-2); }
  :global(.chev) { color: var(--label-3); flex: none; }
</style>
