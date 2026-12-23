import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ANCESTOR, LAW, People } from './people'
import { NODE_H, layoutTree, type Tree } from './layout'

const raw = JSON.parse(readFileSync('public/people/people.json', 'utf8'))
const people = new People(raw)
const id = (key: string) => {
  const p = people.find(key)
  if (!p) throw new Error(key)
  return p.id
}
const measure = (name: string) => name.length * 8 + 24

/** Nothing overlaps, and everyone asked for is there. */
function sound(tree: Tree, shown: number[], what: string) {
  const got = new Set(tree.nodes.map((n) => n.id))
  const wrong = shown.filter((x) => !got.has(x)).map((x) => `${what}: no ${people.list[x].key}`)
  const ns = tree.nodes
  for (let i = 0; i < ns.length; i++) {
    if (!(ns[i].x >= -0.5 && ns[i].y >= 0)) wrong.push(`${what}: ${people.list[ns[i].id].key} at ${ns[i].x}`)
    for (let j = i + 1; j < ns.length; j++) {
      const [a, b] = [ns[i], ns[j]]
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + NODE_H && b.y < a.y + NODE_H) wrong.push(`${what}: ${people.list[a.id].key} over ${people.list[b.id].key}`)
    }
  }
  expect(wrong).toEqual([])
}

describe('people', () => {
  it('keeps every link two-way and free of loops', () => {
    const f = people.family()
    for (const p of people.list) {
      for (const x of f.parents[p.id]) expect(f.children[x.id]).toContain(p.id)
      for (const c of f.children[p.id]) expect(f.parents[c].some((x) => x.id === p.id)).toBe(true)
      for (const w of f.partners[p.id]) expect(f.partners[w]).toContain(p.id)
    }
  })

  it('finds people by any of their names, the best known first', () => {
    expect(people.search('jacob')[0].key).toBe('Israel@Gen.25.26')
    expect(people.search('Abram')[0].name).toBe('Abraham')
    expect(people.search('mary')[0].key).toBe('Mary@Mat.1.16')
    expect(people.search('zzz')).toEqual([])
  })

  it('knows who a verse mentions', () => {
    expect(people.inVerses(1, 21, 3, 3).map((p) => p.name)).toEqual(expect.arrayContaining(['Abraham', 'Isaac', 'Sarah']))
  })

  it('starts from what the passages say', () => {
    const f = people.family()
    const names = (key: string) => f.parents[id(key)].map((p) => people.list[p.id].name)
    expect(names('Joseph@Mat.1.16')).toEqual(['Jacob', 'Heli'])
    expect(names('Mary@Mat.1.16')).toEqual([])
    expect(f.kind(id('Jesus@Isa.7.14'), id('Joseph@Mat.1.16'))).toBe(LAW)
    expect(f.siblings(id('Moses@Exo.2.10')).map((x) => people.list[x].name).sort()).toEqual(['Aaron', 'Miriam'])
  })

  it('changes the family with the reading chosen', () => {
    const q = people.question('jesus-lines')!
    const mary = people.family({ 'jesus-lines': q.views.findIndex((v) => v.title.includes('Mary')) })
    expect(mary.father(id('Mary@Mat.1.16'))).toBe(id('Heli@Luk.3.23'))
    expect(mary.parents[id('Joseph@Mat.1.16')].map((p) => p.id)).toEqual([id('Jacob@Mat.1.15')])
    const gaps = people.family({ 'moses-line': 1 })
    expect(gaps.kind(id('Moses@Exo.2.10'), id('Amram@Exo.6.18'))).toBe(ANCESTOR)
    // Choosing nothing, or going back on a choice, leaves the plain tree.
    expect(people.family({ 'jesus-lines': -1 }).parents).toEqual(people.family().parents)
  })

  it('lays out every chart, question and family without overlaps', () => {
    const plain = people.family()
    for (const c of people.charts) sound(layoutTree(plain, c.people, measure), c.people, c.id)
    for (const q of people.questions) {
      const shown = people.forQuestion(q)
      sound(layoutTree(plain, shown, measure), shown, q.id)
      q.views.forEach((_, i) => {
        const f = people.family({ [q.id]: i })
        sound(layoutTree(f, shown, measure), shown, `${q.id} ${i}`)
        for (const c of people.charts) sound(layoutTree(f, c.people, measure), c.people, `${c.id} with ${q.id} ${i}`)
      })
    }
    for (const p of people.list) {
      const shown = people.around(p.id, plain)
      sound(layoutTree(plain, shown, measure), shown, p.key)
    }
  })
})

describe('names in the text', () => {
  const p = new People(JSON.parse(readFileSync('public/people/people.json', 'utf8')))
  // The verses are real references; the text is made up.
  const found = (b: number, c: number, v: number, text: string, taken: { start: number; end: number }[] = []) =>
    p.mentions(b, c, v, text, taken).map((m) => [text.slice(m.start, m.end), m.person.key])

  it('finds the people a verse is listed for', () => {
    expect(found(1, 13, 5, 'And Lot went; Lot’s tents were many, and Abram stayed.')).toEqual([['Lot', 'Lot@Gen.11.27'], ['Lot', 'Lot@Gen.11.27'], ['Abram', 'Abraham@Gen.11.26']])
    expect(found(19, 23, 4, 'Abram and Lot')).toEqual([])
    expect(found(1, 13, 5, 'a lot of tents')).toEqual([])
  })
  it('leaves a tribe or nation alone', () => {
    expect(found(7, 1, 2, 'Judah shall go')).toEqual([])
    expect(found(1, 44, 14, 'Judah came')).toEqual([['Judah', 'Judah@Gen.29.35']])
    expect(found(9, 7, 6, 'Israel at Mizpah').map((x) => x[0])).not.toContain('Israel')
  })
  it('leaves out names already taken by a place, or shared by two people', () => {
    expect(found(1, 13, 5, 'Lot went', [{ start: 0, end: 3 }])).toEqual([])
    expect(found(43, 14, 22, 'Judas asked him')).toEqual([])
  })
})
