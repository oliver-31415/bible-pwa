import { describe, expect, it } from 'vitest'
import { repeatsOpening } from './headings'

describe('Headings', () => {
  it('spots headings that repeat the opening words of a verse', () => {
    expect(
      repeatsOpening('The LORD Is My Shepherd', 'The LORD is my shepherd; I shall not want.'),
    ).toBe(true)
    expect(
      repeatsOpening('For God So Loved the World', '“For God so loved the world, that he gave'),
    ).toBe(true)
    expect(repeatsOpening('A Psalm of David.', 'The LORD is my shepherd;')).toBe(false)
    expect(repeatsOpening('Jesus', 'Jesus wept.')).toBe(false) // one word is too thin to judge
  })
})
