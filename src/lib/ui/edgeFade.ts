// A sideways-scrolling row fades out at an edge that has more beyond it, as iOS does, so pills running off the
// screen read as "scroll for more" rather than as cut short. Sets data-more on the element: "left", "right" or both.

export function edgeFade(el: HTMLElement) {
  const update = () => {
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    const more = [left && 'left', right && 'right'].filter(Boolean).join(' ')
    if (more) el.dataset.more = more
    else delete el.dataset.more
  }
  const resized = new ResizeObserver(update)
  resized.observe(el)
  // Pills change width as their labels change.
  const changed = new MutationObserver(update)
  changed.observe(el, { subtree: true, childList: true, characterData: true })
  el.addEventListener('scroll', update, { passive: true })
  update()
  return {
    destroy() {
      resized.disconnect()
      changed.disconnect()
      el.removeEventListener('scroll', update)
    },
  }
}
