<script lang="ts">
  // A family tree to pan and zoom. Tapping someone opens their sheet: who they are, their family, and their verses.
  // Where the passages can be read more than one way, a question lists the answers, and choosing one redraws the tree
  // above it. Dashed lines are the ones that aren't plainly by birth.
  import { onMount, untrack } from 'svelte'
  import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleHelp, Waypoints, X } from '@lucide/svelte'
  import Sheet from '../ui/Sheet.svelte'
  import Group from '../ui/Group.svelte'
  import Row from '../ui/Row.svelte'
  import VerseList from '../ui/VerseList.svelte'
  import { nav } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { settings } from '../settings.svelte'
  import { ANCESTOR, LAW, MAYBE, OUTSIDE, loadPeople, type Link, type People, type Person, type Question } from '../people/people'
  import { relate } from '../people/relate'
  import { NODE_H, layoutTree, type TreeNode } from '../people/layout'

  let { chart, person, question, other }: { chart?: string; person?: string; question?: string; other?: string } = $props()

  const depth = nav.stack.length - 1
  const backLabel = $derived(nav.backTitle(depth))

  let people = $state.raw<People | null>(null)
  let failed = $state(false)
  let title = $state('')
  let members = $state.raw<number[]>([])
  let selected = $state<number | null>(null)
  let asked = $state.raw<Question | null>(null)
  /** The sheet that's up: someone's, a question's, the list of questions here, or how two people are related. */
  let sheet = $state<'person' | 'question' | 'questions' | 'tie' | null>(null)
  let sheetEl = $state<Sheet>()

  $effect(() => {
    const t = title
    untrack(() => {
      nav.titles[depth] = t.length > 14 ? 'Back' : t || 'Back'
      nav.tones[depth] = 'bar'
      nav.grouped[depth] = false
    })
  })

  const ctx = document.createElement('canvas').getContext('2d')!
  const widths = new Map<string, number>()
  function measure(name: string) {
    let w = widths.get(name)
    if (w === undefined) {
      ctx.font = `600 15px ${getComputedStyle(document.body).fontFamily}`
      w = Math.ceil(ctx.measureText(name).width) + 27
      widths.set(name, w)
    }
    return w
  }

  const family = $derived(people?.family(settings.value.readings) ?? null)
  const tree = $derived(family && members.length ? layoutTree(family, members, measure) : null)
  const questionsHere = $derived.by(() => {
    if (!people || !tree) return []
    const here = new Set(tree.nodes.map((n) => n.id))
    return people.questions.filter((q) => q.people.filter((x) => here.has(x)).length >= Math.min(2, q.people.length))
  })
  const marked = $derived(new Set(questionsHere.flatMap((q) => q.people)))
  /** The two compared, and the line between them, which an answer chosen can change. */
  const pair = $derived.by(() => {
    const [a, b] = [people?.find(person), people?.find(other)]
    return a && b ? { a, b } : null
  })
  const tie = $derived(family && pair ? relate(family, pair.a.id, pair.b.id) : null)
  /** Everyone on that line, ringed in the tree. */
  const online = $derived(new Set(pair ? [pair.a.id, pair.b.id, ...(tie?.steps.map((s) => s.id) ?? [])] : []))
  const who = $derived(people && selected !== null ? people.list[selected] : null)

  // --- The view: where the tree's origin sits on the screen, and how large it's drawn ---
  let stage: HTMLDivElement
  let width = $state(0)
  let height = $state(0)
  let top = $state(100)
  let cam = $state({ x: 0, y: 0, s: 1 })
  let gliding = $state(false)
  const MAX = 1.6
  const least = $derived(tree ? Math.min(0.7, (width - 32) / Math.max(1, tree.width), (height * 0.44 - top - 32) / Math.max(1, tree.height)) : 0.3)

  function hold(x: number, y: number, s: number) {
    if (!tree) return { x, y, s }
    s = Math.min(MAX, Math.max(least, s))
    // Some of the tree always stays in sight.
    return {
      s,
      x: Math.min(width - 60, Math.max(60 - tree.width * s, x)),
      y: Math.min(height - 80, Math.max(top + 60 - tree.height * s, y)),
    }
  }
  function glide(to: { x: number; y: number; s: number }, animated = true) {
    gliding = animated
    cam = hold(to.x, to.y, to.s)
  }
  /** What the sheet leaves of the screen under the bar. */
  const clear = () => (sheet === null ? height : height - Math.min(height * 0.56, 620))

  function centre(n: TreeNode, animated = true, s = Math.max(cam.s, 0.85)) {
    // The end of the tree doesn't leave the screen half empty, and one that fits is all shown.
    const near = (at: number, size: number, from: number, to: number, lean = 0.5) =>
      size >= to - from ? Math.min(from, Math.max(to - size, at)) : from + (to - from - size) * lean
    const [t, b] = [top + 24, clear() - 40]
    glide({
      s,
      x: near(width / 2 - (n.x + n.w / 2) * s, tree!.width * s, 20, width - 20),
      y: near((t + b) / 2 - (n.y + NODE_H / 2) * s, tree!.height * s, t, b, sheet ? 0.5 : 0.12),
    }, animated)
  }
  function fit(animated = true) {
    if (!tree) return
    const h = clear() - top - 32
    const s = Math.min(1, (width - 32) / tree.width, h / tree.height)
    glide({ s, x: (width - tree.width * s) / 2, y: top + 20 + Math.max(0, h - tree.height * s) * (sheet ? 0.5 : 0.12) }, animated)
  }
  const nodeOf = (id: number) => tree?.nodes.find((n) => n.id === id && !n.spouse) ?? tree?.nodes.find((n) => n.id === id)

  function start() {
    if (!people) return
    const c = people.charts.find((x) => x.id === chart)
    const q = people.question(question)
    const p = people.find(person)
    if (p && pair) {
      title = `${pair.a.name} and ${pair.b.name}`
      members = tie?.members ?? [pair.a.id, pair.b.id]
      sheet = 'tie'
    } else if (c) {
      title = c.title
      members = c.people
    } else if (q) {
      title = 'Interpretations'
      members = people.forQuestion(q)
      asked = q
      sheet = 'question'
    } else if (p) {
      title = p.name
      members = people.around(p.id, people.family(settings.value.readings))
      selected = p.id
      sheet = 'person'
    }
    requestAnimationFrame(() => {
      if (q || (pair && tie && tie.members.length < 8)) return fit(false)
      // A long line between two people opens at its top: whoever they both come from.
      const highest = pair && tie ? tree?.nodes.filter((x) => tie!.members.includes(x.id)).sort((x, y) => x.y - y.y)[0] : undefined
      const n = highest ?? nodeOf(c ? c.focus : p?.id ?? -1)
      if (!tree || !n) return
      const s = Math.min((width - 32) / tree.width, (clear() - top - 32) / tree.height)
      if (s >= 0.75) fit(false)
      else centre(n, false, c ? Math.max(0.75, Math.min(1, (width - 32) / tree.width)) : 0.9)
    })
  }

  onMount(() => {
    loadPeople()
      .then((p) => {
        people = p
        requestAnimationFrame(start)
      })
      .catch(() => (failed = true))
    const ro = new ResizeObserver(() => {
      width = stage.clientWidth
      height = stage.clientHeight
    })
    ro.observe(stage)
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = stage.getBoundingClientRect()
      zoom(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.002))
    }
    const block = (e: Event) => e.preventDefault()
    stage.addEventListener('wheel', wheel, { passive: false })
    stage.addEventListener('gesturestart', block)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(fling)
      stage.removeEventListener('wheel', wheel)
      stage.removeEventListener('gesturestart', block)
    }
  })

  function zoom(x: number, y: number, by: number) {
    const s = Math.min(MAX, Math.max(least, cam.s * by))
    gliding = false
    cam = hold(x - ((x - cam.x) / cam.s) * s, y - ((y - cam.y) / cam.s) * s, s)
  }

  const fingers = new Map<number, { x: number; y: number }>()
  let moved = false
  let travelled = 0
  let last: { x: number; y: number; t: number }[] = []
  let fling = 0
  const middle = () => {
    const ps = [...fingers.values()]
    const x = ps.reduce((a, p) => a + p.x, 0) / ps.length
    const y = ps.reduce((a, p) => a + p.y, 0) / ps.length
    return { x, y, d: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0 }
  }
  function down(e: PointerEvent) {
    // The app's edge swipe doesn't take a drag that starts on the tree.
    e.stopPropagation()
    if (e.pointerType === 'mouse' && e.button !== 0) return
    cancelAnimationFrame(fling)
    if (!fingers.size) {
      moved = false
      travelled = 0
      last = []
    }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  function move(e: PointerEvent) {
    if (!fingers.has(e.pointerId)) return
    const a = middle()
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const b = middle()
    travelled += Math.hypot(b.x - a.x, b.y - a.y)
    if (!moved && travelled < 8 && fingers.size < 2) return
    if (!moved) {
      moved = true
      for (const id of fingers.keys()) stage.setPointerCapture?.(id)
    }
    gliding = false
    const r = stage.getBoundingClientRect()
    const s = a.d > 4 && b.d > 4 ? Math.min(MAX, Math.max(least, cam.s * (b.d / a.d))) : cam.s
    const ax = a.x - r.left
    const ay = a.y - r.top
    cam = hold(b.x - r.left - ((ax - cam.x) / cam.s) * s, b.y - r.top - ((ay - cam.y) / cam.s) * s, s)
    if (fingers.size > 1) last = []
    else last = [...last.filter((p) => e.timeStamp - p.t < 100), { x: e.clientX, y: e.clientY, t: e.timeStamp }]
  }
  function up(e: PointerEvent) {
    if (!fingers.delete(e.pointerId) || fingers.size) return
    const [a, b] = [last[0], last[last.length - 1]]
    if (!moved || !a || a === b || e.timeStamp - b.t > 80 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let vx = (b.x - a.x) / (b.t - a.t)
    let vy = (b.y - a.y) / (b.t - a.t)
    let t = performance.now()
    const step = (now: number) => {
      const dt = Math.min(40, now - t)
      t = now
      cam = hold(cam.x + vx * dt, cam.y + vy * dt, cam.s)
      const slow = Math.exp(-0.004 * dt)
      vx *= slow
      vy *= slow
      if (Math.hypot(vx, vy) > 0.03) fling = requestAnimationFrame(step)
    }
    fling = requestAnimationFrame(step)
  }

  /** Runs after a tap that wasn't the end of a drag. */
  const tap = (run: () => void) => () => {
    if (!moved) run()
  }

  function choose(id: number) {
    selected = id
    sheet = 'person'
    let n = nodeOf(id)
    if (!n && people && family) {
      // Not on this tree: it becomes theirs.
      members = people.around(id, family)
      title = people.list[id].name
    }
    requestAnimationFrame(() => (n = nodeOf(id)) && centre(n))
  }
  function grow(n: TreeNode, ids: number[]) {
    const at = { x: cam.x + n.x * cam.s, y: cam.y + n.y * cam.s }
    members = [...members, ...ids]
    // The one tapped stays under the finger while the tree makes room.
    requestAnimationFrame(() => {
      const m = nodeOf(n.id)
      if (m) glide({ s: cam.s, x: at.x - m.x * cam.s, y: at.y - m.y * cam.s })
    })
  }
  function ask(q: Question) {
    asked = q
    sheet = 'question'
    if (people) {
      members = [...new Set([...members, ...people.forQuestion(q)])]
      requestAnimationFrame(() => {
        if (question) return fit()
        const n = nodeOf(q.people.find((x) => nodeOf(x)) ?? -1)
        if (n) centre(n)
      })
    }
  }
  function answer(q: Question, i: number) {
    const { [q.id]: old, ...rest } = settings.value.readings
    settings.value.readings = old === i ? rest : { ...rest, [q.id]: i }
    requestAnimationFrame(() => {
      if (question) return fit()
      const n = nodeOf(q.people.find((x) => nodeOf(x)) ?? -1)
      if (n) centre(n)
    })
  }

  function openVerse(b: number, c: number, v: number) {
    const back: { screen: Extract<import('../nav.svelte').Screen, { kind: 'family' }>; label: string } = { screen: { kind: 'family', chart, question: sheet === 'question' ? asked?.id : question, person: who?.key ?? person }, label: who && sheet === 'person' ? who.name : title }
    if (sheet === 'person' && who) back.screen = { kind: 'family', chart: undefined, question: undefined, person: who.key }
    else if (sheet !== 'question' && pair) back.screen = { kind: 'family', chart: undefined, question: undefined, person, with: other }
    else if (sheet === 'question') back.screen = { kind: 'family', chart: undefined, question: asked!.id, person: undefined }
    reader.jumpTo(b, c, v, false)
    nav.home()
    nav.back = back
  }

  // --- Someone's sheet ---
  const NOTE = { [ANCESTOR]: 'forefather', [LAW]: 'in law', [MAYBE]: 'uncertain', [OUTSIDE]: 'from Josephus' } as Record<number, string>
  const parentTitle = (l: Link) => {
    const s = people!.list[l.id].sex
    return l.kind === ANCESTOR ? 'Ancestor' : s === 'F' ? 'Mother' : s === 'U' ? 'Parent' : 'Father'
  }
  interface Relation { label: string; people: { p: Person; note?: string }[] }
  const relations = $derived.by<Relation[]>(() => {
    if (!family || !who || !people) return []
    const f = family
    const list = people.list
    const out: Relation[] = []
    for (const l of f.parents[who.id]) {
      const t = parentTitle(l)
      const same = out.find((r) => r.label === t)
      const item = { p: list[l.id], note: l.kind === ANCESTOR ? undefined : NOTE[l.kind] }
      if (same) same.people.push(item)
      else out.push({ label: t, people: [item] })
    }
    const mates = f.partners[who.id]
    if (mates.length) out.push({ label: who.sex === 'F' ? (mates.length > 1 ? 'Husbands' : 'Husband') : mates.length > 1 ? 'Wives' : 'Wife', people: mates.map((x) => ({ p: list[x] })) })
    const kids = f.children[who.id].map((x) => ({ p: list[x], note: NOTE[f.kind(x, who!.id)] }))
    const near = kids.filter((k) => f.kind(k.p.id, who!.id) !== ANCESTOR)
    const far = kids.filter((k) => !near.includes(k)).map((k) => ({ p: k.p }))
    if (near.length) out.push({ label: near.length > 1 ? 'Children' : 'Child', people: near })
    if (far.length) out.push({ label: 'Descendants', people: far })
    const sibs = f.siblings(who.id).map((x) => ({ p: list[x] }))
    if (sibs.length) out.push({ label: 'Brothers and sisters', people: sibs })
    const same = f.same.filter((x) => x.includes(who!.id)).map((x) => ({ p: list[x[0] === who!.id ? x[1] : x[0]] }))
    if (same.length) out.push({ label: 'Perhaps the same as', people: same })
    return out
  })
  const facts = $derived(who && people ? [who.tribe && `Tribe of ${who.tribe}`, people.eras[who.era]].filter(Boolean).join(' · ') : '')
  const theirQuestions = $derived(who && people ? people.questionsAbout(who.id) : [])
  const verses = $derived((who?.refs ?? []).map((r): [number, number] => [r, r]))

  function key(e: KeyboardEvent) {
    if (e.key === 'Escape' && sheet) sheetEl?.dismiss()
  }
</script>

<svelte:window onkeydown={key} />

<div class="family">
  <div class="stage" role="presentation" bind:this={stage} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    {#if tree && people}
      <div class="world" class:gliding style:transform="translate({cam.x}px, {cam.y}px) scale({cam.s})" style:width="{tree.width}px" style:height="{tree.height}px">
        <svg width={tree.width} height={tree.height} aria-hidden="true">
          {#each tree.lines as l, i (i)}
            <polyline points={l.points.map((p) => p.join(',')).join(' ')} class:dashed={l.dashed} />
          {/each}
          {#each tree.same as [a, b] (`${a.id}-${b.id}`)}
            {@const side = a.x + a.w <= b.x ? 1 : a.x >= b.x + b.w ? -1 : 0}
            {@const ax = side > 0 ? a.x + a.w : side < 0 ? a.x : a.x + a.w / 2}
            {@const bx = side > 0 ? b.x : side < 0 ? b.x + b.w : b.x + b.w / 2}
            {@const ay = side ? a.y + NODE_H / 2 : a.y < b.y ? a.y + NODE_H : a.y}
            {@const by = side ? b.y + NODE_H / 2 : a.y < b.y ? b.y : b.y + NODE_H}
            <path class="same" d={side ? `M${ax},${ay} C${(ax + bx) / 2},${ay} ${(ax + bx) / 2},${by} ${bx},${by}` : `M${ax},${ay} L${bx},${by}`} />
          {/each}
        </svg>
        {#each tree.nodes as n, i (`${n.id}-${n.spouse ? i : ''}`)}
          {@const p = people.list[n.id]}
          <div class="slot" style:transform="translate({n.x}px, {n.y}px)" style:width="{n.w}px">
            <button class="node" class:woman={p.sex === 'F'} class:on={selected === n.id && sheet === 'person'} class:asked={(sheet === 'question' && asked?.people.includes(n.id)) || online.has(n.id)} onclick={tap(() => choose(n.id))}>{p.name}</button>
            {#if marked.has(n.id)}<span class="q" aria-hidden="true">?</span>{/if}
            {#if n.up}
              <button class="knob up" aria-label="Show {p.name}’s parents" onclick={tap(() => grow(n, family!.parents[n.id].map((x) => x.id)))}><ChevronUp size={14} strokeWidth={2.8} /></button>
            {/if}
            {#if n.more}
              <button class="knob more" aria-label="Show {n.more} more of {p.name}’s children" onclick={tap(() => grow(n, family!.children[n.id]))}>{n.more}<ChevronDown size={12} strokeWidth={3} /></button>
            {/if}
          </div>
        {/each}
      </div>
    {:else}
      <div class="status">{failed ? 'Couldn’t load the family trees.' : ''}</div>
    {/if}
  </div>

  <div class="chrome" bind:clientHeight={top}>
    <header>
      <button class="back pressable" onclick={() => nav.pop()}>
        <ChevronLeft size={30} strokeWidth={2.2} /><span>{backLabel}</span>
      </button>
      <div class="title">{title}</div>
    </header>
    {#if questionsHere.length && !question}
      <div class="chips">
        <button class="pressable" onclick={() => (questionsHere.length === 1 ? ask(questionsHere[0]) : (sheet = 'questions'))}>
          <CircleHelp size={16} strokeWidth={2.2} />
          {questionsHere.length === 1 ? 'Different interpretations' : `${questionsHere.length} different interpretations`}
        </button>
      </div>
    {/if}
  </div>
</div>

{#if sheet && people}
  {#key sheet}
    <Sheet bind:this={sheetEl} onclose={() => (sheet = null)} dim={false} maxHeight="56vh">
      {#snippet header()}
        <div class="head">
          <h2>{sheet === 'person' ? who?.name : sheet === 'question' ? asked?.title : sheet === 'tie' ? title : 'Different interpretations'}</h2>
          <button class="close pressable" aria-label="Close" onclick={() => sheetEl?.dismiss()}><X size={17} strokeWidth={2.5} /></button>
        </div>
      {/snippet}

      {#if sheet === 'person' && who}
        <div class="body">
          <div class="intro">
            {#if who.also.length}<p>Also {who.also.join(', ')}</p>{/if}
            {#if who.about}<p>{who.about}</p>{/if}
            {#if facts}<p>{facts}</p>{/if}
          </div>
          {#if relations.length}
            <div class="relations">
              {#each relations as r (r.label)}
                <div class="relation">
                  <h3>{r.label}</h3>
                  <div>
                    {#each r.people as x (x.p.id)}
                      <button class="person pressable" onclick={() => choose(x.p.id)}>{x.p.name}{#if x.note}<small>{x.note}</small>{/if}</button>
                    {/each}
                  </div>
                </div>
              {/each}
            </div>
          {:else}
            <p class="quiet">The Bible doesn’t mention any family.</p>
          {/if}
          {#if pair}<button class="compare pressable" onclick={() => (sheet = 'tie')}><ChevronLeft size={17} strokeWidth={2.4} />{pair.a.name} and {pair.b.name}</button>{/if}
          <button class="compare pressable" onclick={() => nav.push({ kind: 'people', relate: who!.key })}><Waypoints size={17} strokeWidth={2.1} />How are they related to…</button>
          {#if theirQuestions.length}
            <section>
              <h3>Different interpretations</h3>
              <div class="card">
                {#each theirQuestions as q (q.id)}
                  <button class="q-row row-press" onclick={() => ask(q)}><span>{q.title}</span><ChevronRight size={17} strokeWidth={2.3} /></button>
                {/each}
              </div>
            </section>
          {/if}
          {#if verses.length}
            <section>
              <h3>{verses.length === 1 ? '1 verse' : `${verses.length} verses`}</h3>
              <VerseList refs={verses} onopen={openVerse} />
            </section>
          {/if}
        </div>
      {:else if sheet === 'tie' && pair}
        <div class="body">
          {#if tie}
            <div class="intro">
              <p class="tie">{tie.text}{#if tie.also}{' '}{tie.also}{/if}</p>
              {#each tie.notes as n (n)}<p>{n}</p>{/each}
            </div>
            <ol class="line">
              <li><button class="pressable" class:end={true} onclick={() => choose(pair!.a.id)}>{pair.a.name}</button></li>
              {#each tie.steps as s, i (i)}
                <li><button class="pressable" class:end={i === tie.steps.length - 1} onclick={() => choose(s.id)}>{people.list[s.id].name}</button><span>{s.how}</span></li>
              {/each}
            </ol>
          {:else}
            <p class="tie">The Bible doesn’t give a family link between them.</p>
            {#if pair.a.tribe && pair.a.tribe === pair.b.tribe}<p class="quiet">Both were of the tribe of {pair.a.tribe}.</p>{/if}
          {/if}
          <button class="compare pressable" onclick={() => nav.push({ kind: 'people', relate: pair!.a.key })}><Waypoints size={17} strokeWidth={2.1} />Compare {pair.a.name} with someone else</button>
        </div>
      {:else if sheet === 'question' && asked}
        <div class="body">
          <p class="about">{asked.about}</p>
          <div class="views" role="radiogroup" aria-label={asked.title}>
            {#each asked.views as v, i (i)}
              {@const on = settings.value.readings[asked.id] === i}
              <div class="view" class:on>
                <button role="radio" aria-checked={on} onclick={() => answer(asked!, i)}>
                  <span class="dot"></span>
                  <span class="words">
                    <strong>{v.title}</strong>
                    <span class="held">{v.who}</span>
                    <span class="why">{v.text}</span>
                  </span>
                </button>
              </div>
            {/each}
          </div>
          <section>
            <h3>Passages</h3>
            <VerseList refs={[...asked.refs, ...asked.views.flatMap((v) => v.refs)].filter((r, i, a) => a.findIndex((x) => x[0] === r[0]) === i).sort((a, b) => a[0] - b[0])} onopen={openVerse} />
          </section>
        </div>
      {:else if sheet === 'questions'}
        <div class="q-list">
          <Group>
            {#each questionsHere as q (q.id)}
              {@const chosen = q.views[settings.value.readings[q.id] ?? -1]}
              <Row title={q.title} subtitle={chosen ? `Chosen: ${chosen.title}` : undefined} chevron onclick={() => ask(q)} />
            {/each}
          </Group>
        </div>
      {/if}
    </Sheet>
  {/key}
{/if}

<style>
  .family { position: absolute; inset: 0; overflow: hidden; background: var(--bg); }
  .stage { position: absolute; inset: 0; touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; }
  .status { position: absolute; inset: 0; display: grid; place-items: center; font: var(--t-subhead); color: var(--label-2); }
  .world { position: absolute; top: 0; left: 0; transform-origin: 0 0; }
  .world.gliding { transition: transform 0.42s var(--ease-ios); }
  svg { position: absolute; inset: 0; overflow: visible; }
  polyline { fill: none; stroke: color-mix(in srgb, var(--label) 34%, var(--bg)); stroke-width: 1.5; stroke-linejoin: round; }
  polyline.dashed { stroke-dasharray: 4 4; }
  .same { fill: none; stroke: var(--tint); stroke-width: 2; stroke-dasharray: 1 6; stroke-linecap: round; }
  .slot { position: absolute; top: 0; left: 0; height: 36px; }
  .node {
    width: 100%; height: 36px; border-radius: 9px; background: var(--node); color: var(--label);
    font: 600 15px/34px var(--font-ui); text-align: center; white-space: nowrap; box-shadow: inset 0 0 0 1px var(--edge);
  }
  .family { --node: #f4f3f7; --edge: rgba(60, 60, 67, 0.2); }
  :global([data-theme='dark']) .family { --node: #242428; --edge: rgba(235, 235, 245, 0.18); }
  .node.woman { border-radius: 18px; background: color-mix(in srgb, var(--tint) 13%, var(--node)); }
  .node.asked { box-shadow: inset 0 0 0 2px var(--tint); }
  .node.on { background: var(--tint-fill); color: #fff; box-shadow: none; }
  .q {
    position: absolute; top: -7px; right: -6px; width: 17px; height: 17px; border-radius: 50%; pointer-events: none;
    background: var(--tint-fill); color: #fff; font: 700 11px/17px var(--font-ui); text-align: center; box-shadow: 0 0 0 2px var(--bg);
  }
  .knob {
    position: absolute; left: 50%; display: flex; align-items: center; justify-content: center; gap: 1px; height: 18px; min-width: 26px;
    padding: 0 5px; border-radius: 9px; transform: translateX(-50%); background: var(--bg); color: var(--tint);
    font: 600 11px/18px var(--font-ui); box-shadow: 0 0 0 1px var(--edge);
  }
  /* A finger-sized target round a small mark. */
  .knob::after { content: ''; position: absolute; inset: -6px -10px; }
  .knob.up { top: -12px; }
  .knob.more { bottom: -12px; }

  .chrome { position: absolute; top: 0; left: 0; right: 0; pointer-events: none; }
  .chrome > * { pointer-events: auto; }
  header {
    position: relative; display: flex; align-items: center; height: calc(44px + var(--safe-top)); padding: var(--safe-top) 6px 0 2px;
    background: var(--bar); -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px); box-shadow: 0 0.5px 0 var(--separator);
  }
  .back { display: flex; align-items: center; color: var(--tint); font: var(--t-body); height: 44px; padding-right: 8px; margin-left: -4px; }
  .back span { margin-left: -4px; max-width: 96px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .title { position: absolute; left: 100px; right: 100px; text-align: center; font: var(--t-headline); pointer-events: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .chips { display: flex; justify-content: center; padding: 10px 16px 0; pointer-events: none; }
  .chips button {
    pointer-events: auto; display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 14px 0 11px; border-radius: 17px;
    background: var(--bar); -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px);
    color: var(--tint); font: 500 14px/18px var(--font-ui); box-shadow: 0 0 0 0.5px var(--separator), var(--shadow);
  }

  .head { display: flex; align-items: center; gap: 12px; padding: 4px 16px 10px; }
  .head h2 { flex: 1; min-width: 0; margin: 0; font: var(--t-title2); text-wrap: balance; }
  .close { display: grid; place-items: center; flex: none; width: 30px; height: 30px; border-radius: 50%; background: var(--fill-3); color: var(--label-2); }
  .body { padding: 0 16px 28px; display: flex; flex-direction: column; gap: 18px; }
  .intro { display: flex; flex-direction: column; gap: 3px; }
  .intro p, .quiet, .about { margin: 0; font: var(--t-subhead); color: var(--label-2); }
  .about { color: var(--label); }
  h3 { margin: 0 4px 6px; font: var(--t-footnote); text-transform: uppercase; letter-spacing: 0.02em; color: var(--tint); }
  .intro .tie, .tie { margin: 0; font: 600 17px/23px var(--font-ui); color: var(--label); }
  .compare { align-self: flex-start; display: flex; align-items: center; gap: 7px; padding: 8px 14px; border-radius: 10px; background: var(--fill-3); color: var(--tint); font: 600 15px/20px var(--font-ui); text-align: left; }
  .line { margin: 0; padding: 0; list-style: none; }
  .line li { position: relative; display: flex; align-items: center; gap: 10px; padding: 4px 0 4px 22px; }
  .line li::before { content: ''; position: absolute; left: 4px; top: 50%; width: 9px; height: 9px; margin-top: -4.5px; border-radius: 50%; background: var(--tint); z-index: 1; }
  .line li + li::after { content: ''; position: absolute; left: 7.75px; bottom: 50%; height: 100%; width: 1.5px; background: var(--separator-opaque); }
  .line button { min-height: 32px; font: 500 16px/20px var(--font-ui); color: var(--label); text-align: left; }
  .line button.end { font-weight: 700; }
  .line span { flex: 1; min-width: 0; font: var(--t-footnote); color: var(--label-2); }
  .relations { display: flex; flex-direction: column; gap: 14px; }
  .relation > div { display: flex; flex-wrap: wrap; gap: 7px; }
  .person { display: flex; align-items: baseline; gap: 6px; min-height: 34px; padding: 7px 13px; border-radius: 17px; background: var(--fill-3); color: var(--label); font: 500 15px/20px var(--font-ui); }
  .person small { font: 400 13px/20px var(--font-ui); color: var(--label-2); }
  .card { background: var(--cell); border-radius: var(--r-group); overflow: hidden; }
  .q-row { position: relative; display: flex; align-items: center; gap: 10px; width: 100%; padding: 11px 14px; text-align: left; font: var(--t-subhead); color: var(--label); }
  .q-row span { flex: 1; }
  .q-row :global(svg) { flex: none; color: var(--label-3); }
  .q-row + .q-row::before { content: ''; position: absolute; top: 0; left: 14px; right: 0; height: 0.5px; background: var(--separator); }
  .q-list { padding-bottom: 8px; }
  .views { display: flex; flex-direction: column; gap: 9px; }
  .view { background: var(--cell); border-radius: var(--r-group); }
  .view.on { box-shadow: inset 0 0 0 2px var(--tint); }
  .view button { display: flex; gap: 11px; width: 100%; padding: 13px 14px; text-align: left; color: var(--label); }
  .dot { flex: none; width: 20px; height: 20px; margin-top: 1px; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--label-3); }
  .on .dot { box-shadow: inset 0 0 0 6px var(--tint); }
  .words { display: flex; flex-direction: column; gap: 3px; }
  .words strong { font: 600 16px/21px var(--font-ui); }
  .held { font: var(--t-footnote); color: var(--label-2); }
  .why { margin-top: 3px; font: var(--t-subhead); }
</style>
