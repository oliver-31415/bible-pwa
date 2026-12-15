// In a home-screen app iOS doesn't shrink the layout when the keyboard opens; it pans the visual viewport instead,
// which drags fixed bars and sheets with it. This publishes the keyboard's height as --kb, so sheets and the chapter
// can sit above it, and puts the page back where it was when the keyboard closes.

export function trackKeyboard() {
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement
  let up = false

  // Scrolls the focused field (with an editor's Cancel and Save) above the keyboard inside its own scroller, never by
  // moving the window. The hidden primer is skipped; the real field gets its turn on focusin.
  const reveal = () => {
    const el = document.activeElement
    if (!(el instanceof HTMLElement) || el.id === 'keyboard-primer' || !el.matches('input, textarea')) return
    const target = el.closest('.editor') ?? el
    const scroller = target.closest('.scroll')
    if (!scroller) return
    const limit = Math.min(vv.offsetTop + vv.height, scroller.getBoundingClientRect().bottom) - 12
    const over = target.getBoundingClientRect().bottom - limit
    if (over > 0) scroller.scrollTop += over
  }

  const update = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
    root.style.setProperty('--kb', `${Math.round(kb)}px`)
    // iOS also pans to show the caret, which would add to the --kb lift and push headers off screen. Undo it.
    if (kb > 0 && (window.scrollY > 0 || vv.offsetTop > 0)) window.scrollTo(0, 0)
    if (kb > 0 && !up) requestAnimationFrame(reveal)
    up = kb > 0
  }
  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
  // While typing, floating controls (the chapter pill) step aside rather than sit on the keyboard's bar.
  const typing = () => {
    const el = document.activeElement
    root.toggleAttribute('data-typing', el instanceof HTMLElement && el.id !== 'keyboard-primer' && el.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, [contenteditable]'))
  }
  document.addEventListener('focusin', () => { typing(); if (up) requestAnimationFrame(reveal) })
  document.addEventListener('focusout', () => setTimeout(typing, 50))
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
