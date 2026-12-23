import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { People, type RawPeople } from './people'
import { relate } from './relate'

const people = new People(JSON.parse(readFileSync('public/people/people.json', 'utf8')) as RawPeople)
const family = people.family()
const id = (key: string) => people.find(key)!.id
const said = (a: string, b: string) => relate(family, id(a), id(b))
const ABRAHAM = 'Abraham@Gen.11.26'

/** Pairs the Android tests check too: every 61st person with every 97th. */
const FIXTURE = 'src/lib/people/relate.fixture.json'

describe('how two people are related', () => {
  it('names close relations', () => {
    expect(said(ABRAHAM, 'Isaac@Gen.17.19')!.text).toBe('Isaac was Abraham’s son.')
    expect(said('Isaac@Gen.17.19', ABRAHAM)!.text).toBe('Abraham was Isaac’s father.')
    expect(said('Lot@Gen.11.27', ABRAHAM)!.text).toBe('Abraham was Lot’s uncle.')
    expect(said(ABRAHAM, 'Lot@Gen.11.27')!.text).toBe('Lot was Abraham’s nephew.')
    expect(said(ABRAHAM, 'Israel@Gen.25.26')!.text).toBe('Jacob was Abraham’s grandson.')
    expect(said('Isaac@Gen.17.19', 'Ishmael@Gen.16.11')!.text).toBe('Ishmael was Isaac’s half-brother.')
    expect(said('Moses@Exo.2.10', 'Aaron@Exo.4.14')!.text).toBe('Aaron was Moses’ brother.')
  })

  it('goes through marriages', () => {
    expect(said('Moses@Exo.2.10', 'Jethro@Exo.2.18')!.text).toMatch(/father-in-law/)
    const sarah = said(ABRAHAM, 'Sarah@Gen.11.29')!
    expect(sarah.text).toBe('Sarah was Abraham’s wife.')
    expect(sarah.also).toBe('She was also his half-sister.')
    const rebekah = said('Isaac@Gen.17.19', 'Rebekah@Gen.22.23')!
    expect(rebekah.also).toBe('She was also his first cousin, once removed.')
  })

  it('says who distant relatives have in common', () => {
    const tie = said('Moses@Exo.2.10', 'David@Rut.4.17')!
    expect(tie.notes[0]).toBe('Both came from Jacob.')
    expect(tie.steps.at(-1)!.id).toBe(id('David@Rut.4.17'))
  })

  it('has nothing for people with no family', () => {
    expect(said(ABRAHAM, 'Paul@Act.7.58')).toBeNull()
    expect(said(ABRAHAM, ABRAHAM)).toBeNull()
  })

  it('agrees with the pairs shared with Android', () => {
    const pairs: [number, number][] = []
    const linked = people.list.filter((p) => family.parents[p.id].length || family.children[p.id].length || family.partners[p.id].length)
    for (let i = 0; i < 260; i++) pairs.push([linked[(i * 61) % linked.length].id, linked[(i * 97 + 13) % linked.length].id])
    for (const p of linked.slice(0, 160)) for (const m of family.partners[p.id].slice(0, 1)) pairs.push([p.id, m])
    const out = pairs.map(([a, b]) => {
      const t = relate(family, a, b)
      return [people.list[a].key, people.list[b].key, t ? [t.text, t.also, ...t.notes, ...t.steps.map((s) => s.how)].filter(Boolean).join(' | ') : '']
    })
    if (!existsSync(FIXTURE) || process.env.UPDATE_FIXTURE) writeFileSync(FIXTURE, `${JSON.stringify(out, null, 0).replaceAll('],[', '],\n[')}\n`)
    expect(out).toEqual(JSON.parse(readFileSync(FIXTURE, 'utf8')))
  })
})
