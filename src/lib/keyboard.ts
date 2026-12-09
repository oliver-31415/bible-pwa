// In a home-screen app iOS doesn't shrink the layout when the keyboard opens; it pans the visual viewport instead,
// which drags fixed bars and sheets with it. This publishes the keyboard's height as --kb, so sheets and the chapter
// can sit above it, and puts the page back where it was when the keyboard closes.

export function trackKeyboard() {
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement
  let up = false
  const update = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
    root.style.setProperty('--kb', `${Math.round(kb)}px`)
    // iOS also scrolls the window to show the caret, which would add to the --kb lift and push headers off screen.
    // Undo that, and let the field's own scroller bring it (and its buttons) clear of the keyboard instead.
    if (kb > 0 && window.scrollY > 0) window.scrollTo(0, 0)
    if (kb > 0 && !up) {
      const field = document.activeElement instanceof HTMLElement ? document.activeElement.closest('.editor, .field, input') : null
      requestAnimationFrame(() => field?.scrollIntoView({ block: 'nearest' }))
    }
    up = kb > 0
  }
  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
  // iOS often leaves the window scrolled after the keyboard goes, which shifts every fixed element and misplaces taps.
  document.addEventListener('focusout', () => setTimeout(() => {
    if (!document.activeElement || document.activeElement === document.body) window.scrollTo(0, 0)
  }, 50))
  update()
}

/**
 * iOS only raises the keyboard for a focus made while handling a tap. A form that mounts later (after a database
 * round trip, or in a sheet that animates in) can't focus itself in time, so the tap that opens it focuses this
 * hidden field first; once the keyboard is up, the form can move focus to its own field.
 */
export function primeKeyboard() {
  let el = document.getElementById('keyboard-primer') as HTMLInputElement | null
  if (!el) {
    el = document.createElement('input')
    el.id = 'keyboard-primer'
    el.setAttribute('aria-hidden', 'true')
    el.tabIndex = -1
    el.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;pointer-events:none'
    document.body.append(el)
  }
  el.focus({ preventScroll: true })
}
