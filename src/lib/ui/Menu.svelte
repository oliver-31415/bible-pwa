<script lang="ts" module>
  export interface MenuItem {
    label: string
    icon?: import('svelte').Component<{ size?: number; strokeWidth?: number }>
    checked?: boolean
    destructive?: boolean
    run: () => void
  }
</script>

<script lang="ts">
  // An iOS pull-down menu: a blurred rounded panel that springs from its button, with hairline-separated rows,
  // a checkmark on the current choice and icons on the right, as UIMenu draws them.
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
    const left = Math.max(16, Math.min(r.left, innerWidth - 266))
    pos = { top: r.bottom + 6, bottom: innerHeight - r.top + 6, left, right: innerWidth - r.right, up, room }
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
      <button role="menuitem" class:destructive={item.destructive} onclick={() => choose(item)}>
        <span class="check">{#if item.checked}<Check size={17} strokeWidth={2.6} />{/if}</span>
        <span class="label">{item.label}</span>
        {#if item.icon}<item.icon size={19} strokeWidth={1.9} />{/if}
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
    min-width: 250px;
    max-width: calc(100vw - 32px);
    border-radius: 13px;
    overflow: hidden auto;
    overscroll-behavior: contain;
    background: color-mix(in srgb, var(--bg-elevated) 92%, transparent);
    -webkit-backdrop-filter: blur(40px) saturate(180%);
    backdrop-filter: blur(40px) saturate(180%);
    box-shadow: 0 10px 50px rgba(0, 0, 0, 0.25), 0 0 0 0.5px var(--separator);
    transform: translateZ(0);
    animation: pop 0.32s var(--ease-ios);
  }
  @keyframes pop {
    from { transform: translateZ(0) scale(0.6); opacity: 0; }
    to { transform: translateZ(0) scale(1); opacity: 1; }
  }
  .menu button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    padding: 11px 16px 11px 8px;
    font: var(--t-body);
    text-align: left;
    color: var(--label);
  }
  .menu button + button { box-shadow: 0 -0.5px 0 var(--separator); }
  .menu button:active { background: var(--fill-2); }
  .menu button.destructive { color: var(--red); }
  .header {
    padding: 9px 16px 7px;
    font: var(--t-footnote);
    color: var(--label-2);
    box-shadow: 0 0.5px 0 var(--separator);
  }
  .check { width: 20px; display: grid; place-items: center; flex: none; }
  .label { flex: 1; }
</style>
