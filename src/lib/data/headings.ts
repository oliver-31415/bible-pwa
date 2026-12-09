const NOT_WORD = /[^\p{L}\p{N}]+/u

function words(s: string): string[] {
  return s.toLowerCase().split(NOT_WORD).filter((w) => w.length > 0)
}

/**
 * Both editions sometimes title a section with its own opening words ("The LORD Is My Shepherd" over
 * "The LORD is my shepherd; I shall not want"). On screen that reads as the verse printed twice.
 */
export function repeatsOpening(heading: string, verse: string): boolean {
  const h = words(heading)
  if (h.length < 2) return false
  const v = words(verse)
  if (v.length < h.length) return false
  for (let i = 0; i < h.length; i++) {
    if (v[i] !== h[i]) return false
  }
  return true
}
