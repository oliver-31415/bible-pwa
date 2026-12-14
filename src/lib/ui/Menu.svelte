<script lang="ts" module>
  export interface MenuItem {
    label: string
    /** A second, smaller line under the label (a Bible's full name). */
    detail?: string
    icon?: import('svelte').Component<{ size?: number; strokeWidth?: number }>
    checked?: boolean
    destructive?: boolean
    run: () => void
  }
</script>

<script lang="ts">
  // A pull-down menu in the app's one dropdown style (the same as Search's filter pills, FilterDropdown): a solid
  // rounded panel just off its button, compact rounded rows, the current choice tinted with a tick on the right,
  // and icons on the right.
  import type { Snippet } from 'svelte'
  import { Check } from '@lucide/svelte'

  let { items, label, children, align = 'right', header }: {
    items: MenuItem[]
    label: string
    children: Snippet
    align?: 'left' | 'right'
    header?: string
  } = $props()

  let open = $state(false)
  let anchor: HTMLButtonElement
  let pos = $state({ top: 0, bottom: 0, left: 0, right: 0, up: false, room: 0 })

  function toggle() {
    const r = anchor.getBoundingClientRect()
    // Opens upward near the bottom of the screen, as UIMenu does: when it doesn't fit below and there's more room
    // above. A menu taller than its room (landscape, many Bibles) scrolls rather than running off screen.
    const below = innerHeight - r.bottom
    const up = below < items.length * 45 + 22 && r.top > below
    const room = Math.max(120, (up ? r.top : below) - 22)
    const left = Math.max(12, Math.min(r.left, innerWidth - 242))
    pos = { top: r.bottom + 8, bottom: innerHeight - r.top + 8, left, right: innerWidth - r.right, up, room }
    open = !open
  }

  /**
   * Moves the menu to <body>: a blurred bar (backdrop-filter) becomes the containing block for fixed children,
   * which would shrink the dismiss veil to the bar and trap the menu under the bottom capsule.
   */
  function portal(node: HTMLElement) {
    document.body.append(node)
    return { destroy: () => node.remove() }
  }

  function choose(item: MenuItem) {
    open = false
    // At once, inside the tap, so an action that raises the keyboard, shares or picks a file is still allowed to.
    item.run()
  }
</script>

<svelte:window onkeydown={(e) => open && e.key === 'Escape' && (open = false)} />

<button class="anchor pressable" bind:this={anchor} aria-label={label} aria-haspopup="menu" aria-expanded={open} onclick={toggle}>
  {@render children()}
</button>

{#if open}
  <div class="veil" use:portal onclick={() => (open = false)} aria-hidden="true"></div>
  <div
    class="menu"
    class:up={pos.up}
    use:portal
    role="menu"
    style:top={pos.up ? undefined : `${pos.top}px`}
    style:bottom={pos.up ? `${pos.bottom}px` : undefined}
    style:left={align === 'left' ? `${pos.left}px` : undefined}
    style:right={align === 'right' ? `${pos.right}px` : undefined}
    style:transform-origin="{pos.up ? 'bottom' : 'top'} {align}"
    style:max-height="{pos.room}px"
  >
    {#if header}<div class="header" role="presentation">{header}</div>{/if}
    {#each items as item}
      <button role="menuitem" class="row" class:checked={item.checked} class:destructive={item.destructive} onclick={() => choose(item)}>
        <span class="label">{item.label}{#if item.detail}<small>{item.detail}</small>{/if}</span>
        {#if item.checked}<Check size={18} strokeWidth={2.6} />{:else if item.icon}<item.icon size={19} strokeWidth={1.9} />{/if}
      </button>
    {/each}
  </div>
{/if}

<style>
  .anchor { display: grid; place-items: center; min-width: 44px; min-height: 44px; color: var(--tint); }
  .veil { position: fixed; inset: 0; z-index: 60; touch-action: none; }
  .menu {
    position: fixed;
    z-index: 61;
    box-sizing: border-box;
    min-width: 230px;
    max-width: calc(100vw - 24px);
    padding: 6px;
    border-radius: 16px;
    overflow: hidden auto;
    overscroll-behavior: contain;
    background: var(--bg-elevated);
    box-shadow: 0 0 0 0.5px var(--separator), 0 14px 36px rgba(0, 0, 0, 0.18), 0 3px 8px rgba(0, 0, 0, 0.08);
    --ink: var(--tint);
    animation: drop 0.2s var(--ease-ios);
  }
  :global([data-theme='dark']) .menu {
    box-shadow: 0 0 0 0.5px var(--separator), 0 14px 36px rgba(0, 0, 0, 0.55);
    --ink: color-mix(in srgb, var(--tint) 65%, white);
  }
  @keyframes drop {
    from { opacity: 0; transform: translateY(-6px) scale(0.97); }
  }
  .menu.up { animation-name: rise; }
  @keyframes rise {
    from { opacity: 0; transform: translateY(6px) scale(0.97); }
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 6px 12px;
    border-radius: 10px;
    font: var(--t-body);
    text-align: left;
    color: var(--label);
  }
  .row:active { background: var(--fill-2); }
  .row.checked { color: var(--ink); font-weight: 600; background: color-mix(in srgb, var(--tint) 10%, transparent); }
  .row.destructive { color: var(--red); }
  .row :global(svg) { flex: none; }
  .row:not(.checked):not(.destructive) :global(svg) { color: var(--label-2); }
  .header {
    padding: 8px 12px 6px;
    font: var(--t-footnote);
    color: var(--label-2);
  }
  .label { flex: 1; display: flex; flex-direction: column; }
  .label small { font: var(--t-footnote); font-weight: 400; color: var(--label-2); }
</style>
