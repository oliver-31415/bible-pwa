// Press and hold on words of the original to choose them: the word held, and as the finger slides on, the ones up to
// it. The words are elements marked data-w, their place in the line.

export interface HoldOptions {
  /** The word held, and the one the finger is on now. */
  choose: (anchor: number, to: number) => void
}

const HOLD_MS = 480

export function holdToChoose(node: HTMLElement, options: HoldOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let anchor: number | null = null
  let startX = 0
  let startY = 0

  /** The word under a point, or the nearest: along a row before across rows. */
  function pick(x: number, y: number): number | null {
    let best: number | null = null
    let least = Infinity
    for (const el of node.matches('[data-w]') ? [node] : node.querySelectorAll<HTMLElement>('[data-w]')) {
      for (const r of el.getClientRects()) {
        const dx = Math.max(r.left - x, x - r.right, 0)
        const dy = Math.max(r.top - y, y - r.bottom, 0)
        if (dy * 4 + dx < least) {
          least = dy * 4 + dx
          best = Number(el.dataset.w)
        }
      }
    }
    return best
  }

  function down(e: PointerEvent) {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return stop()
    startX = e.clientX
    startY = e.clientY
    clearTimeout(timer)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    // A mouse dragged over the words would pull the sheet instead (a finger's drag is stopped below).
    if (e.pointerType === 'mouse') e.stopPropagation()
    timer = setTimeout(() => {
      anchor = pick(startX, startY)
      if (anchor != null) options.choose(anchor, anchor)
    }, HOLD_MS)
  }
  function move(e: PointerEvent) {
    if (!e.isPrimary) return
    if (anchor == null) {
      if (Math.abs(e.clientX - startX) > 8 || Math.abs(e.clientY - startY) > 8) stop()
      return
    }
    const to = pick(e.clientX, e.clientY)
    if (to != null) options.choose(anchor, to)
  }
  function stop() {
    clearTimeout(timer)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
    if (anchor == null) return
    anchor = null
    // The click a hold ends in isn't a tap, wherever it lands (between two words, on the row around them).
    const swallow = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 60)
  }
  // While words are being chosen nothing scrolls and the sheet isn't pulled; only a non-passive listener can stop iOS.
  function touchMove(e: TouchEvent) {
    if (anchor == null) return
    if (e.cancelable) e.preventDefault()
    e.stopPropagation()
  }
  const menu = (e: Event) => e.preventDefault()

  node.addEventListener('pointerdown', down)
  node.addEventListener('touchmove', touchMove, { passive: false })
  node.addEventListener('contextmenu', menu)
  return {
    update: (next: HoldOptions) => (options = next),
    destroy() {
      stop()
      node.removeEventListener('pointerdown', down)
      node.removeEventListener('touchmove', touchMove)
      node.removeEventListener('contextmenu', menu)
    },
  }
}
