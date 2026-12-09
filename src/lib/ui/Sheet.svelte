<script lang="ts">
  // An iOS sheet: rises from the bottom with UIKit's curve, has a grabber, and follows a downward drag from its
  // header, or from its content once that is scrolled to the top, closing if released far or fast enough. `full`
  // takes the large detent; otherwise it sizes to its content up to that height. `header` stays pinned above the
  // scrolling `children`; `maxHeight` caps it (the study sheet leaves the verse visible above).
  import { onMount, type Snippet } from 'svelte'
  import { nav } from '../nav.svelte'

  let {
    onclose,
    full = false,
    maxHeight,
    header,
    children,
    scroller = $bindable(),
    keepHeight = false,
    dim = true,
    dirty,
  }: {
    onclose: () => void
    full?: boolean
    maxHeight?: string
    header?: Snippet
    children: Snippet
    scroller?: HTMLDivElement
    /** Grows but never shrinks while open, so controls don't move under the finger when content changes. */
    keepHeight?: boolean
    /**
     * False for a sheet that leaves what's above it readable, as UIKit's undimmed medium detent does: the study
     * sheet keeps its verse in view above it.
     */
    dim?: boolean
    /** Unsaved work: a pull-down or a tap outside then asks before discarding it, as UIKit's form sheets do. */
    dirty?: () => boolean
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

  let closeTimer: ReturnType<typeof setTimeout> | undefined
  export function dismiss() {
    if (closing) return
    closing = true
    shown = false
    closeTimer = setTimeout(onclose, 320)
  }
  onMount(() => () => clearTimeout(closeTimer))
  $effect(() => {
    nav.dimmed = shown && dim
    return () => (nav.dimmed = false)
  })

  /** Closing by gesture (pull, tap outside, Escape); the sheet's own Cancel and Save call dismiss() directly. */
  function leave() {
    if (!dirty?.()) return dismiss()
    drag = 0
    nav.confirm({
      title: 'Discard changes?',
      actions: [
        { label: 'Discard Changes', role: 'destructive', run: dismiss },
        { label: 'Keep Editing', role: 'cancel' },
      ],
    })
  }

  // Drag to dismiss. The header takes pointer events (it never scrolls). The content takes touch events, so a pull
  // down from its top can claim the gesture before iOS starts scrolling: once iOS scrolls, it cancels the pointer and
  // the drag would snap back. A mouse uses the pointer path everywhere.
  let startY = 0
  let lastY = 0
  let lastT = 0
  let velocity = 0

  function begin(y: number, t: number) {
    startY = lastY = y
    lastT = t
    velocity = 0
    dragging = true
  }
  function follow(y: number, t: number) {
    const dy = y - startY
    // Upward drags resist, like a rubber band.
    drag = dy > 0 ? dy : dy / 6
    velocity = (y - lastY) / Math.max(1, t - lastT)
    lastY = y
    lastT = t
  }
  function release() {
    if (!dragging) return
    dragging = false
    const h = panel.offsetHeight
    if (drag > h * 0.3 || (velocity > 0.6 && drag > 20)) leave()
    else drag = 0
  }

  function down(e: PointerEvent, content: boolean) {
    if ((e.pointerType === 'mouse' && e.button !== 0) || ownsDrag(e.target)) return
    if (content && (e.pointerType !== 'mouse' || (scroller?.scrollTop ?? 0) > 0)) return
    begin(e.clientY, e.timeStamp)
  }
  function move(e: PointerEvent) {
    if (dragging && !touching) follow(e.clientY, e.timeStamp)
  }
  // A cancelled pointer (iOS took the gesture) snaps back rather than counting as a release.
  function cancel() {
    if (touching) return
    dragging = false
    drag = 0
  }

  let touching = false
  let touchStartY = 0
  let atTop = false
  /** Controls that move with the finger themselves: a slider, a field, a zoomed map. */
  const ownsDrag = (t: EventTarget | null) => !!(t as Element | null)?.closest?.('input, textarea, [data-no-sheet-drag]')

  function touchStart(e: TouchEvent) {
    if (ownsDrag(e.target)) return
    touching = true
    touchStartY = e.touches[0].clientY
    atTop = (scroller?.scrollTop ?? 0) <= 0
  }
  function touchMove(e: TouchEvent) {
    if (!touching) return
    const y = e.touches[0].clientY
    if (!dragging) {
      if (!atTop || y - touchStartY < 6 || (scroller?.scrollTop ?? 0) > 0) return
      begin(touchStartY, e.timeStamp)
    }
    e.preventDefault()
    follow(y, e.timeStamp)
  }
  function touchEnd() {
    touching = false
    release()
  }

  onMount(() => {
    const el = scroller!
    el.addEventListener('touchstart', touchStart, { passive: true })
    el.addEventListener('touchmove', touchMove, { passive: false })
    el.addEventListener('touchend', touchEnd)
    el.addEventListener('touchcancel', touchEnd)
    return () => {
      el.removeEventListener('touchstart', touchStart)
      el.removeEventListener('touchmove', touchMove)
      el.removeEventListener('touchend', touchEnd)
      el.removeEventListener('touchcancel', touchEnd)
    }
  })
</script>

<svelte:window onpointermove={move} onpointerup={() => !touching && release()} onpointercancel={cancel} onkeydown={(e) => e.key === 'Escape' && !nav.alert && leave()} />

<div class="scrim" class:shown class:clear={!dim} style:opacity={shown ? Math.max(0, 1 - drag / 600) : 0} onclick={leave} aria-hidden="true"></div>
<div
  class="sheet"
  class:shown
  class:dragging
  class:full
  bind:this={panel}
  role="dialog"
  aria-modal={dim}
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
  /* Undimmed: taps reach the page above, as with UIKit's undimmed detent. */
  .scrim.clear { background: transparent; pointer-events: none; }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    /* Above the keyboard when one is open (see keyboard.ts). */
    bottom: var(--kb, 0px);
    z-index: 41;
    display: flex;
    flex-direction: column;
    max-height: calc(100% - var(--safe-top) - 12px - var(--kb, 0px));
    background: var(--bg-sheet);
    border-radius: var(--r-sheet) var(--r-sheet) 0 0;
    box-shadow: 0 -1px 0 var(--separator), var(--shadow);
    transition: transform 0.42s var(--ease-ios);
    will-change: transform;
  }
  .sheet.full { height: calc(100% - var(--safe-top) - 12px - var(--kb, 0px)); }
  /* Grouped cells inside a sheet sit a step above it, as UIKit's elevated grouped colours do. */
  :global([data-theme='dark']) .sheet { --cell: #2c2c2e; }
  :global([data-theme='dark'][data-paper]) .sheet { --cell: #322b21; }
  .sheet.dragging { transition: none; }
  .head { flex: none; touch-action: none; padding-top: 6px; }
  .grabber {
    width: 36px;
    height: 5px;
    border-radius: 3px;
    background: var(--label-3);
    margin: 0 auto 6px;
  }
  /* Content scrolls on under the home indicator, inset like a UIScrollView's, not clipped above it. */
  .body { flex: 1 1 auto; min-height: 0; overscroll-behavior-y: none; padding-bottom: max(0px, calc(var(--safe-bottom) - var(--kb, 0px))); }
  @media (min-width: 700px) {
    .sheet { left: 50%; right: auto; width: 640px; margin-left: -320px; }
  }
</style>
