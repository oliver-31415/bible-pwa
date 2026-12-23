<script lang="ts">
  // Family trees: search for anyone, the people of the chapter being read, ready-made family lines, and the places
  // where the lines can be read more than one way. With `relate`, it chooses the two people to compare.
  import { onMount } from 'svelte'
  import Page from '../ui/Page.svelte'
  import Group from '../ui/Group.svelte'
  import Row from '../ui/Row.svelte'
  import { Search, X } from '@lucide/svelte'
  import { nav } from '../nav.svelte'
  import { label } from '../labels'
  import { settings } from '../settings.svelte'
  import { loadPeople, type People, type Person } from '../people/people'

  let { book, chapter, relate }: { book?: number; chapter?: number; relate?: string } = $props()

  let people = $state.raw<People | null>(null)
  let failed = $state(false)
  let query = $state('')
  onMount(() => {
    loadPeople().then((p) => (people = p)).catch(() => (failed = true))
  })

  const results = $derived(people && query.trim() ? people.search(query).filter((p) => p.key !== relate) : [])
  const here = $derived(people && book && chapter ? people.inVerses(book, chapter).slice(0, 12) : [])
  const first = $derived(relate ? (people?.find(relate) ?? null) : null)
  /** The best known, to start from before anything's typed. */
  const known = $derived(people && relate !== undefined ? people.list.filter((p) => p.sex !== 'G' && p.key !== relate).sort((a, b) => b.refs.length - a.refs.length).slice(0, 24) : [])
  const title = $derived(relate === undefined ? 'Family Trees' : first ? `${first.name} and…` : 'Two People')
  function pick(p: Person) {
    if (relate === undefined) nav.push({ kind: 'family', person: p.key })
    else if (!first) nav.push({ kind: 'people', relate: p.key })
    else nav.push({ kind: 'family', person: first.key, with: p.key })
  }
  const about = (p: Person) => p.about || (p.tribe ? `Tribe of ${p.tribe}` : p.era >= 0 ? people!.eras[p.era] : '')
</script>

<Page {title} grouped>
  {#snippet below()}
    <div class="field">
      <Search size={17} strokeWidth={2.2} />
      <input bind:value={query} type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" placeholder="Search people" onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      {#if query}<button class="clear" aria-label="Clear" onclick={() => (query = '')}><X size={14} strokeWidth={3} /></button>{/if}
    </div>
  {/snippet}

  <div class="body">
    {#if failed}
      <p class="none">Couldn’t load the family trees.</p>
    {:else if query.trim()}
      {#if results.length}
        <Group>
          {#each results as p (p.key)}
            <Row title={p.name} subtitle={about(p)} chevron onclick={() => pick(p)} />
          {/each}
        </Group>
      {:else if people}
        <p class="none">No one called “{query.trim()}”.</p>
      {/if}
    {:else if people && relate !== undefined}
      <p class="hint">{first ? `Choose who to compare with ${first.name}.` : 'Choose the first person.'}</p>
      <Group header="Often mentioned">
        {#each known as p (p.key)}
          <Row title={p.name} subtitle={about(p)} chevron onclick={() => pick(p)} />
        {/each}
      </Group>
    {:else if people}
      {#if here.length}
        <section class="here">
          <h2>In {label(book!, chapter!)}</h2>
          <div>
            {#each here as p (p.key)}
              <button class="pressable" onclick={() => nav.push({ kind: 'family', person: p.key })}>{p.name}</button>
            {/each}
          </div>
        </section>
      {/if}
      <Group>
        <Row title="How are two people related?" subtitle="Choose any two, and see the line between them" chevron onclick={() => nav.push({ kind: 'people', relate: '' })} />
      </Group>
      <Group header="Family lines">
        {#each people.charts as c (c.id)}
          <Row title={c.title} subtitle={c.text} chevron onclick={() => nav.push({ kind: 'family', chart: c.id })} />
        {/each}
      </Group>
      <Group header="Different interpretations" footer="Choosing an answer changes the trees. Until then they show what the passages say.">
        {#each people.questions as q (q.id)}
          {@const chosen = q.views[settings.value.readings[q.id] ?? -1]}
          <Row title={q.title} subtitle={chosen ? `Chosen: ${chosen.title}` : undefined} chevron onclick={() => nav.push({ kind: 'family', question: q.id })} />
        {/each}
      </Group>
    {/if}
  </div>
</Page>

<style>
  .field {
    display: flex; align-items: center; gap: 6px; height: 36px; margin: 2px 16px 10px; padding: 0 10px;
    border-radius: 10px; background: var(--fill-3); color: var(--label-2);
  }
  input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font: var(--t-body); color: var(--label); -webkit-appearance: none; appearance: none; }
  input::-webkit-search-cancel-button { display: none; }
  .clear { display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--label-3); color: var(--bg); }
  .body { padding-top: 18px; }
  .none { font: var(--t-subhead); color: var(--label-2); text-align: center; margin: 32px 16px; }
  .hint { font: var(--t-subhead); color: var(--label-2); margin: 0 32px 18px; }
  .here { margin: 0 16px 26px; }
  .here h2 { font: var(--t-footnote); text-transform: uppercase; color: var(--label-2); margin: 0 16px 8px; letter-spacing: 0.02em; }
  .here div { display: flex; flex-wrap: wrap; gap: 8px; }
  .here button { height: 34px; padding: 0 14px; border-radius: 17px; background: var(--cell); color: var(--label); font: 500 15px/20px var(--font-ui); }
</style>
