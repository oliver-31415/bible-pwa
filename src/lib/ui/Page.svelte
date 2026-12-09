<script lang="ts">
  // A pushed screen in the iOS manner: a translucent navigation bar with a "‹ Back" button, a large title at the top
  // of the content that hands over to the bar's small title as it scrolls away, and the bar's hairline appearing only
  // once content is underneath it.
  import { untrack, type Snippet } from 'svelte'
  import { ChevronLeft } from '@lucide/svelte'
  import { nav } from '../nav.svelte'

  let {
    title,
    subtitle,
    back,
    actions,
    below,
    children,
    grouped = false,
    scroller = $bindable(),
  }: {
    title: string
    subtitle?: string
    back?: string
    actions?: Snippet
    /** Pinned under the bar, e.g. a segmented control or search field. */
    below?: Snippet
    children: Snippet
    /** Grouped-list background, as Settings uses. */
    grouped?: boolean
    scroller?: HTMLDivElement
  } = $props()

  let scrolled = $state(0)
  let belowHeight = $state(0)
  // This screen's place in the stack, fixed when it's pushed; its title becomes the next screen's Back label.
  const depth = nav.stack.length - 1
  $effect(() => {
    const label = title.length > 14 ? 'Back' : title
    untrack(() => (nav.titles[depth] = label))
  })
  const backLabel = $derived(back ?? nav.backTitle(depth))
  $effect(() => {
    const tone = scrolled > 44 || below ? 'bar' : grouped ? 'grouped' : 'bg'
    untrack(() => {
      nav.tones[depth] = tone
      nav.grouped[depth] = grouped
    })
  })
</script>

<div class="page" class:grouped>
  <header class="bar" class:edge={scrolled > 44 || below}>
    <div class="row">
      <button class="back pressable" onclick={() => nav.pop()}>
        <ChevronLeft size={30} strokeWidth={2.2} />
        <span>{backLabel}</span>
      </button>
      <div class="small" class:visible={scrolled > 38 || !!below}>{title}</div>
      <div class="actions">{@render actions?.()}</div>
    </div>
    {#if below}<div class="below" bind:clientHeight={belowHeight}>{@render below()}</div>{/if}
  </header>
  <div class="content scroll" style:--below-h="{belowHeight}px" bind:this={scroller} onscroll={(e) => (scrolled = (e.currentTarget as HTMLElement).scrollTop)}>
    {#if !below}
      <div class="large">
        <h1>{title}</h1>
        {#if subtitle}<p class="secondary">{subtitle}</p>{/if}
      </div>
    {/if}
    {@render children()}
  </div>
</div>

<style>
  .page {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
  .page.grouped { background: var(--bg-grouped); }
  .bar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 5;
    padding-top: var(--safe-top);
    background: transparent;
    transition: background 0.2s, box-shadow 0.2s;
  }
  .bar.edge {
    background: var(--bar);
    -webkit-backdrop-filter: saturate(180%) blur(20px);
    backdrop-filter: saturate(180%) blur(20px);
    box-shadow: 0 0.5px 0 var(--separator);
  }
  .row {
    position: relative;
    display: flex;
    align-items: center;
    height: 44px;
    padding: 0 8px 0 2px;
  }
  .back {
    display: flex;
    align-items: center;
    color: var(--tint);
    font: var(--t-body);
    height: 44px;
    padding-right: 8px;
    margin-left: -4px;
  }
  .back span { margin-left: -4px; max-width: 96px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .small {
    position: absolute;
    left: 136px;
    right: 136px;
    text-align: center;
    font: var(--t-headline);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
    transition: opacity 0.15s;
    pointer-events: none;
  }
  .small.visible { opacity: 1; }
  .actions { margin-left: auto; display: flex; align-items: center; gap: 4px; color: var(--tint); }
  .content {
    flex: 1;
    padding-top: calc(var(--safe-top) + 44px);
    padding-bottom: calc(var(--safe-bottom) + 24px + var(--kb, 0px));
  }
  .bar:has(.below) + .content { padding-top: calc(var(--safe-top) + 44px + var(--below-h, 0px)); }
  .large { padding: 4px 16px 8px; }
  .large h1 { font: var(--t-large-title); letter-spacing: 0.01em; margin: 0; }
  .large p { margin: 2px 0 0; font: var(--t-subhead); }
</style>
