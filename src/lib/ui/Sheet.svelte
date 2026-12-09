<script lang="ts">
  // An iOS sheet: rises from the bottom with UIKit's curve, has a grabber, and follows a downward drag from its
  // header, or from its content once that is scrolled to the top, closing if released far or fast enough. `full`
  // takes the large detent; otherwise it sizes to its content up to that height. `header` stays pinned above the
  // scrolling `children`; `maxHeight` caps it (the study sheet leaves the verse visible above).
  import { onMount, type Snippet } from 'svelte'

  let {
    onclose,
    full = false,
    maxHeight,
    header,
    children,
    scroller = $bindable(),
    keepHeight = false,
  }: {
    onclose: () => void
    full?: boolean
    maxHeight?: string
    header?: Snippet
    children: Snippet
    scroller?: HTMLDivElement
    /** Grows but never shrinks while open, so controls don't move under the finger when content changes. */
    keepHeight?: boolean
  } = $props()

  let shown = $state(false)
  let closing = $state(false)
  let drag = $state(0)
  let dragging = $state(false)
  let panel: HTMLDivElement
  let tallest = $state(0)

  onMount(() => {
    requestAnimationFrame(() => (shown = true))
    if (!keepHeight) return
    const ro = new ResizeObserver(() => (tallest = Math.max(tallest, panel.offsetHeight)))
    ro.observe(panel)
    return () => ro.disconnect()
  })

  export function dismiss() {
    if (closing) return
    closing = true
    shown = false
    setTimeout(onclose, 320)
  }

  // Drag to dismiss.
  let startY = 0
  let lastY = 0
  let lastT = 0
  let velocity = 0
  let fromContent = false

  function down(e: PointerEvent, content: boolean) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    fromContent = content
    if (content && (scroller?.scrollTop ?? 0) > 0) return
    startY = lastY = e.clientY
    lastT = e.timeStamp
    velocity = 0
    dragging = true
  }

  function move(e: PointerEvent) {
    if (!dragging) return
    const dy = e.clientY - startY
    if (fromContent && (scroller?.scrollTop ?? 0) > 0) {
      dragging = false
      drag = 0
      return
    }
    // Upward drags resist, like a rubber band.
    drag = dy > 0 ? dy : dy / 6
    const dt = Math.max(1, e.timeStamp - lastT)
    velocity = (e.clientY - lastY) / dt
    lastY = e.clientY
    lastT = e.timeStamp
  }

  function up() {
    if (!dragging) return
    dragging = false
    const h = panel.offsetHeight
    if (drag > h * 0.3 || (velocity > 0.6 && drag > 20)) dismiss()
    else drag = 0
  }
</script>

<svelte:window onpointermove={move} onpointerup={up} onpointercancel={up} />

<div class="scrim" class:shown style:opacity={shown ? Math.max(0, 1 - drag / 600) : 0} onclick={dismiss} aria-hidden="true"></div>
<div
  class="sheet"
  class:shown
  class:dragging
  class:full
  bind:this={panel}
  role="dialog"
  aria-modal="true"
  style:transform={shown ? `translateY(${drag}px)` : 'translateY(100%)'}
  style:max-height={maxHeight}
  style:min-height={keepHeight && tallest ? `min(${tallest}px, ${maxHeight ?? '100%'})` : undefined}
>
  <div class="head" onpointerdown={(e) => down(e, false)}>
    <div class="grabber"></div>
    {@render header?.()}
  </div>
  <div class="body scroll" bind:this={scroller} onpointerdown={(e) => down(e, true)}>
    {@render children()}
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: var(--scrim);
    opacity: 0;
    transition: opacity 0.35s var(--ease-ios);
    z-index: 40;
  }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 41;
    display: flex;
    flex-direction: column;
    max-height: calc(100% - var(--safe-top) - 12px);
    background: var(--bg-sheet);
    border-radius: var(--r-sheet) var(--r-sheet) 0 0;
    box-shadow: 0 -1px 0 var(--separator), var(--shadow);
    transition: transform 0.42s var(--ease-ios);
    will-change: transform;
    padding-bottom: var(--safe-bottom);
  }
  .sheet.full { height: calc(100% - var(--safe-top) - 12px); }
  .sheet.dragging { transition: none; }
  .head { flex: none; touch-action: none; padding-top: 6px; }
  .grabber {
    width: 36px;
    height: 5px;
    border-radius: 3px;
    background: var(--label-3);
    margin: 0 auto 6px;
  }
  .body { flex: 1 1 auto; min-height: 0; }
  @media (min-width: 700px) {
    .sheet { left: 50%; right: auto; width: 640px; margin-left: -320px; }
  }
</style>
