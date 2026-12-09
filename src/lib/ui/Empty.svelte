<script lang="ts">
  // An empty list or search, as iOS's ContentUnavailableView shows one: a large muted symbol, a title and a line of
  // help, centred where the content would be.
  import type { Component } from 'svelte'

  let { icon: Icon, title, detail }: { icon?: Component<{ size?: number; strokeWidth?: number }>; title: string; detail?: string } = $props()
</script>

<div class="empty">
  {#if Icon}<Icon size={48} strokeWidth={1.6} />{/if}
  <h3>{title}</h3>
  {#if detail}<p>{detail}</p>{/if}
</div>

<style>
  .empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 72px 32px; text-align: center; color: var(--label-3); }
  h3 { font: var(--t-title3); color: var(--label); margin: 8px 0 0; }
  p { font: var(--t-subhead); color: var(--label-2); margin: 0; }
</style>
