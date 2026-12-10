import { describe, expect, it } from 'vitest'
import { byline, contentsOf, partOf, placeOf } from './contents'

describe('study Bible contents', () => {
  it('places a chart beside its verse, in a book introduction, or in a part introduction', () => {
    expect(placeOf('sbcht45009006-2309')).toMatchObject({ group: 'Romans', at: 'Romans 9:6', href: 'bible:v/45009006' })
    expect(placeOf('sbchtintro0201-0114')).toMatchObject({ group: 'Exodus', at: 'Introduction to Exodus', href: 'bible:a/bk02' })
    expect(placeOf('sbchtprophintro01-1300')).toMatchObject({ group: 'The Prophetic Books', href: 'bible:a/prophintro' })
    expect(placeOf('weights').group).toBe('Tables')
  })

  it('sorts charts into Bible order, with part introductions before their books', () => {
    const a = (anchor: string) => ({ translationId: 1, anchor, title: anchor, html: '' })
    const { charts } = contentsOf(['sbcht45009006-2309', 'weights', 'sbchtntintro01-1910', 'sbchttimeintro01-1893', 'sbcht40010001-1950', 'harmony', 'sbcht44011028-2241', 'sbcht01007024-0038'].map(a))
    expect(charts.map((c) => c.anchor)).toEqual(['sbcht01007024-0038', 'sbchttimeintro01-1893', 'sbchtntintro01-1910', 'sbcht40010001-1950', 'harmony', 'sbcht44011028-2241', 'sbcht45009006-2309', 'weights'])
  })

  it('reads the author and the part a book belongs to', () => {
    expect(byline('<p><i>D. A. Carson</i></p> <p>It has been said')).toBe('D. A. Carson')
    expect(byline('<p><b>Author</b></p>')).toBe('')
    expect(partOf(45)?.intro).toBe('lettintro')
    expect(partOf(19)?.intro).toBe('wisintro')
  })
})
