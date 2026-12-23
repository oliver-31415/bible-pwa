<script lang="ts">
  // The study Bible on the selected verses: its notes (plus the owner's own notes that mention them), cross-references
  // and translation footnotes, as tabs under a pinned title with ‹ › to step verse by verse. Links open articles in
  // place (with a back stack) or jump to verses; a cross-reference peeks at its verse first. The same sheet shows
  // maps, the articles list, book introductions and index entries.
  import { onMount, tick, untrack } from 'svelte'
  import { ChevronLeft, ChevronRight, MapPin, User, X } from '@lucide/svelte'
  import Sheet from '../ui/Sheet.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import MapPager from './MapPager.svelte'
  import ArticleContents from './ArticleContents.svelte'
  import ChartPicture from './ChartPicture.svelte'
  import { db } from '../db/client.svelte'
  import { nav, type SheetRequest, type StudyPlace } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { passageLabel, reference, spanLabel } from '../labels'
  import { sanitize, linkClick, verseLink, crossRefCodes, footnoteLead, unlinkLead, indexSubject } from '../rich'
  import { contentsOf, isChart, isEssay, partOf, placeOf, byline, type Contents } from '../contents'
  import { loadAtlas, type Atlas, type Place } from '../atlas/atlas'
  import { loadPeople, type People } from '../people/people'
  import { CROSS_REFERENCE, FOOTNOTE, type Article, type PassageWithTags, type StudyNote, type VerseMark } from '../types'

  let { request, onclose }: { request: Extract<SheetRequest, { kind: 'study' }>; onclose: () => void } = $props()
  let sheet: Sheet
  let scroller = $state<HTMLDivElement>()

  // Turning the page with the sheet open on verses re-points the request in place (see Reader.turn).
  const ref = $derived(request.ref)
  // Rotating changes whether the sheet leaves the verse showing above it.
  let vw = $state(innerWidth)
  let vh = $state(innerHeight)
  const portrait = $derived(vh > vw)
  const place: StudyPlace = request.place ?? {}

  type Tab = 'notes' | 'crossrefs' | 'footnotes'
  let tab = $state<Tab>(place.tab ?? 'notes')
  // One verse can be stepped through the chapter with the arrows; a range stays as opened.
  let stepped = $state<number | null>(place.verse ?? null)
  // A verse tapped on the page above (the sheet is undimmed on verses) moves the notes there.
  $effect(() => {
    const v = nav.studyVerse
    if (v != null && v !== stepped) {
      stepped = v
      if (scroller) scroller.scrollTop = 0
    }
  })
  const start = $derived(stepped ?? request.start)
  const end = $derived(stepped ?? request.end)

  let data = $state<{ notes: StudyNote[]; marks: VerseMark[]; mentions: PassageWithTags[] } | null>(null)
  let atlas = $state<Atlas | null>(null)
  let people = $state.raw<People | null>(null)
  let verses = $state<number[]>([])
  let anchor = $state<string | null>(place.article ?? null)
  // Articles opened from other articles, so Back retraces them.
  let history = $state<string[]>([])
  let article = $state<Article | null>(null)
  let maps = $state<Article[]>([])
  let contents = $state<Contents | null>(null)
  let mapIndex = $state(0)
  const abbreviations = $derived(new Map((reader.translations ?? []).map((t) => [t.id, t.abbreviation])))

  // A page turn re-points the sheet: back to its first verse, at the top. Declared before the loads below, so they
  // only ever see the new chapter with the reset verse.
  let shownRef = untrack(() => request.ref)
  $effect(() => {
    const r = ref
    if (r !== untrack(() => shownRef)) {
      shownRef = r
      stepped = null
      if (scroller) scroller.scrollTop = 0
    }
  })
  $effect(() => {
    const r = ref
    let stale = false
    if (r && reader.translation) db.verseNumbers(reader.translation.id, r.book, r.chapter).then((v) => !stale && (verses = v))
    return () => (stale = true)
  })

  // Loaded together, so a sheet opened on Footnotes lands there instead of flashing Notes first. A slower, older load
  // (stepping fast, or turning the page) never overwrites a newer one.
  $effect(() => {
    if (!ref) return
    const [s, e] = [start, end]
    let stale = false
    Promise.all([
      db.notesAt(ref.book, ref.chapter * 1000 + s, ref.chapter * 1000 + e),
      db.marks(ref.book, ref.chapter * 1000 + s, ref.chapter * 1000 + e),
      db.mentioning(ref.book, ref.chapter * 1000 + s, ref.chapter * 1000 + e),
    ]).then(([notes, marks, mentions]) => !stale && (data = { notes, marks, mentions }))
    return () => (stale = true)
  })

  onMount(async () => {
    loadAtlas().then((a) => (atlas = a)).catch(() => {})
    loadPeople().then((p) => (people = p)).catch(() => {})
    await tick()
    if (scroller && place.notesScroll && !anchor) scroller.scrollTop = place.notesScroll
  })


  $effect(() => {
    const a = anchor
    article = null
    if (!a) return
    if (a === 'maps' || a.startsWith('map')) {
      db.articleTitles('map').then((m) => {
        maps = m
        mapIndex = Math.max(0, m.findIndex((x) => x.anchor === a))
      })
    }
    // The contents pages, and where an open article stands among them.
    if (!contents && !a.startsWith('conc') && !a.startsWith('map')) {
      Promise.all([db.contents(), db.articleTitles('map')]).then(([c, m]) => {
        contents = contentsOf(c)
        if (!maps.length) maps = m
      })
    }
    if (a.startsWith('@')) {
      // A contents page.
    } else if (a !== 'maps' && !a.startsWith('map')) {
      db.article(a).then(async (x) => {
        article = x
        // Back from a link: the article opens where it was left.
        if (a === place.article && place.articleScroll && scroller) {
          await tick()
          scroller.scrollTop = place.articleScroll
        }
      })
    }
  })

  const places = $derived<Place[]>(!anchor && ref && atlas ? atlas.placesIn(ref.book, ref.chapter, start, end).slice(0, 12) : [])
  const persons = $derived(!anchor && ref && people ? people.inVerses(ref.book, ref.chapter, start, end).slice(0, 8) : [])
  const crossRefs = $derived(data?.marks.filter((m) => m.kind === CROSS_REFERENCE) ?? [])
  const footnotes = $derived(data?.marks.filter((m) => m.kind === FOOTNOTE) ?? [])
  const tabs = $derived(
    [
      (data?.notes.length || data?.mentions.length || places.length || persons.length) && 'notes',
      crossRefs.length && 'crossrefs',
      footnotes.length && 'footnotes',
    ].filter(Boolean) as Tab[],
  )
  const shownTab = $derived(tabs.includes(tab) ? tab : tabs[0] ?? 'notes')
  const several = $derived(new Set(footnotes.map((m) => m.translationId)).size > 1)
  const isMap = $derived(!!anchor && anchor !== 'maps' && anchor.startsWith('map'))
  /** An article or chart is open: its full title heads the page, as long titles don't fit the bar. */
  const reading = $derived(!!anchor && !anchor.startsWith('@') && anchor !== 'maps' && !isMap)

  function openArticle(a: string) {
    if (anchor) history = [...history, anchor]
    anchor = a
    if (scroller) scroller.scrollTop = 0
  }

  const back = $derived(history.length > 0 || (anchor != null && ref != null))
  /** Back names the place it returns to, as on pushed screens; long names become "Back". */
  const backLabel = $derived.by(() => {
    const prev = history[history.length - 1] as string | undefined
    const name =
      prev == null ? (ref ? reference(ref.book, ref.chapter, start, end) : '')
      : prev === 'maps' ? 'Maps'
      : prev.startsWith('@') ? PAGE_TITLES[prev]
      : prev.startsWith('conc') ? 'Index'
      : ''
    return name && name.length <= 14 ? name : 'Back'
  })
  function goBack() {
    if (history.length) {
      anchor = history[history.length - 1]
      history = history.slice(0, -1)
    } else anchor = null
  }

  /** Where the sheet is, so swiping back after a link returns here. */
  function here(): StudyPlace {
    const top = scroller?.scrollTop ?? 0
    return { article: anchor, notesScroll: anchor ? 0 : top, articleScroll: anchor ? top : 0, tab: shownTab, verse: stepped }
  }

  function onLink(href: string) {
    if (href.startsWith('bible:a/')) return openArticle(href.slice(8))
    const v = verseLink(href)
    if (!v) return
    // Links take you there; the breadcrumb brings you back to this sheet as it was.
    nav.trail = [...nav.trail, { ...request, place: here() }]
    reader.jumpTo(v.book, v.chapter, v.verse, false)
    // Opened over Search or the Study library: the verse is in the reader, so go there.
    if (nav.stack.length > 1) nav.home()
    else sheet.dismiss()
  }

  function step(to: number) {
    stepped = to
    if (scroller) scroller.scrollTop = 0
    nav.studyVerse = to
  }

  // A cross-reference opens in place first, in the translation being read; "Open" then goes there.
  let peeks = $state<Record<number, { href: string; text: string | null }[]>>({})
  async function peek(markId: number, href: string) {
    const list = peeks[markId] ?? []
    if (list.some((p) => p.href === href)) {
      peeks = { ...peeks, [markId]: list.filter((p) => p.href !== href) }
      return
    }
    const v = verseLink(href)
    const t = reader.translation
    if (!v || !t) return onLink(href)
    const text = (await db.range(t.id, v.book, v.chapter, v.verse, v.verse))[0]?.text ?? null
    peeks = { ...peeks, [markId]: [...list, { href, text }] }
  }

  const at = $derived(verses.indexOf(start))
  const title = $derived.by(() => {
    if (!anchor) return ref ? reference(ref.book, ref.chapter, start, end) : ''
    if (anchor === 'maps') return 'Maps'
    if (anchor.startsWith('@')) return PAGE_TITLES[anchor] ?? ''
    if (isMap) return (maps[mapIndex]?.title ?? '').replace(/^Map \d+:\s*/, '')
    if (anchor.startsWith('conc')) return indexSubject(article?.title ?? '').subject
    return article?.title ?? ''
  })

  const PAGE_TITLES: Record<string, string> = { '@articles': 'Articles', '@intros': 'Introductions', '@essays': 'Essays', '@charts': 'Charts' }

  /** Where an open article stands: the verse a chart sits beside, an essay's place in the series, a book's part. */
  const context = $derived.by((): { text: string; link?: { label: string; href: string }; byline?: boolean } | null => {
    if (!anchor || !article || !contents) return null
    if (isChart(article)) {
      const p = placeOf(anchor)
      if (!p.href) return null
      return { text: p.href.startsWith('bible:v/') ? 'Chart beside' : 'Chart in the', link: { label: p.href.startsWith('bible:v/') ? p.at : p.at.replace(/^Introduction/, 'introduction'), href: p.href } }
    }
    if (isEssay(article)) {
      const i = contents.essays.findIndex((e) => e.anchor === anchor)
      const by = byline(article.html)
      return i >= 0 ? { text: `Essay ${i + 1} of ${contents.essays.length}${by ? ` · ${by}` : ''}`, byline: !!by } : null
    }
    const book = /^bk(\d+)$/.exec(anchor)
    const part = book ? partOf(Number(book[1])) : undefined
    const intro = part ? contents.intros.get(part.intro) : undefined
    if (part && intro) return { text: 'Part of', link: { label: part.title.replace(/^The /, 'the '), href: `bible:a/${part.intro}` } }
    return null
  })

  /** Essay blocks with their kind: a paragraph that is nothing but bold text heads a section; italic, a subsection. */
  function blocks(html: string) {
    const doc = new DOMParser().parseFromString(`<body>${sanitize(html)}</body>`, 'text/html')
    return [...doc.body.children].filter((el) => el.textContent?.trim() || el.tagName === 'TABLE').map((el) => {
      const only = el.children.length === 1 && el.children[0].textContent === el.textContent ? el.children[0].tagName : ''
      const kind = /^(B|STRONG)$/.test(only) ? 'heading' : /^(I|EM)$/.test(only) ? 'subheading' : 'paragraph'
      return { kind, el }
    })
  }
</script>

<svelte:window bind:innerWidth={vw} bind:innerHeight={vh} />

<Sheet
  bind:this={sheet}
  bind:scroller
  {onclose}
  full={anchor != null}
  keepHeight={anchor == null}
  dim={anchor != null || !ref || nav.stack.length > 1}
  maxHeight={anchor == null && ref && portrait ? '64%' : undefined}
>
  {#snippet header()}
    <div class="head">
      <div class="title-row" class:nested={back && anchor}>
        {#if back && anchor}
          <button class="back pressable" onclick={goBack}><ChevronLeft size={28} strokeWidth={2.2} /><span>{backLabel}</span></button>
        {/if}
        <h2 class:vh={reading}>{title}</h2>
        {#if back && anchor}<span class="balance"></span>{/if}
        {#if !anchor && ref && start === end && at >= 0 && verses.length > 1}
          <button class="arrow pressable" aria-label="Previous verse" disabled={at <= 0} onclick={() => step(verses[at - 1])}><ChevronLeft size={24} strokeWidth={2.2} /></button>
          <button class="arrow pressable" aria-label="Next verse" disabled={at >= verses.length - 1} onclick={() => step(verses[at + 1])}><ChevronRight size={24} strokeWidth={2.2} /></button>
        {/if}
        {#if !anchor}
          <!-- Undimmed over the page, the sheet can't be closed by tapping outside, so it carries a close button. -->
          <button class="close" aria-label="Close" onclick={() => sheet.dismiss()}><X size={16} strokeWidth={3} /></button>
        {/if}
      </div>
      {#if !anchor && tabs.length > 1}
        <Segmented
          options={tabs}
          value={shownTab}
          label={(t) => ({ notes: 'Notes', crossrefs: 'Cross-refs', footnotes: 'Footnotes' })[t]}
          onchange={(t) => (tab = t)}
        />
      {/if}
    </div>
  {/snippet}

  <div class="content">
    {#if !anchor && ref}
      {#if !data}
        <div class="loading"></div>
      {:else if tabs.length === 0}
        <p class="empty">Nothing on these verses.</p>
      {:else if shownTab === 'notes'}
        {#if data.mentions.length}
          <section class="mentions">
            <h3>In your notes</h3>
            {#each data.mentions as p (p.passage.id)}
              <button class="mention pressable" disabled={p.passage.book === 0} onclick={() => onLink(`bible:v/${String(p.passage.book).padStart(2, '0')}${String(p.passage.chapter).padStart(3, '0')}${String(p.passage.verseStart).padStart(3, '0')}`)}>
                <strong>{passageLabel(p.passage)}</strong>
                <span>{p.passage.note}</span>
              </button>
            {/each}
          </section>
        {/if}
        {#if persons.length}
          <section class="places" class:first={places.length} aria-label="People mentioned">
            {#each persons as p (p.key)}
              <button class="place-chip pressable" onclick={() => nav.push({ kind: 'family', person: p.key })}>
                <User size={15} strokeWidth={2.2} /><span>{p.name}</span>
              </button>
            {/each}
          </section>
        {/if}
        {#if places.length}
          <section class="places" aria-label="Places mentioned">
            {#each places as p (p.id)}
              <button class="place-chip pressable" onclick={() => nav.push({ kind: 'atlas', place: p.id })}>
                <MapPin size={15} strokeWidth={2.2} /><span>{p.name}</span>
              </button>
            {/each}
          </section>
        {/if}
        {#each data.notes as n (n.id)}
          <div class="note prose" onclick={(e) => linkClick(e, onLink)} role="presentation">{@html sanitize(unlinkLead(n.html))}</div>
        {/each}
      {:else}
        {@const list = shownTab === 'crossrefs' ? crossRefs : footnotes}
        {#each list as m (m.id)}
          <div class="mark">
            {#if start !== end || (shownTab === 'footnotes' && several)}
              <div class="lead">{[start !== end ? `v${m.pos % 1000}` : '', shownTab === 'footnotes' && several ? abbreviations.get(m.translationId) : ''].filter(Boolean).join(' · ')}</div>
            {/if}
            {#if m.phrase.trim()}<div class="phrase reading">{m.phrase}</div>{/if}
            {#if m.kind === FOOTNOTE}
              <!-- An alternative rendering of scripture, so it's set like scripture; the title already names the verse. -->
              <div class="footnote reading" onclick={(e) => linkClick(e, onLink)} role="presentation">{@html sanitize(m.html.replace(footnoteLead, ''))}</div>
            {:else}
              <div class="refs prose" onclick={(e) => linkClick(e, (href) => (href.startsWith('bible:v/') ? peek(m.id!, href) : onLink(href)))} role="presentation">{@html sanitize(crossRefCodes(m.html))}</div>
              {#each peeks[m.id!] ?? [] as p (p.href)}
                {@const v = verseLink(p.href)!}
                <div class="peek">
                  <p class="reading">{p.text ?? ''}</p>
                  <button class="pressable tint" onclick={() => onLink(p.href)}>Open {reference(v.book, v.chapter, v.verse, v.verse)}</button>
                </div>
              {/each}
            {/if}
          </div>
        {/each}
      {/if}
    {:else if anchor === 'maps'}
      <div class="list">
        {#each maps as m, i (m.anchor)}
          <button class="item row-press" onclick={() => openArticle(m.anchor)}>
            <span class="no">{i + 1}</span>{m.title.replace(/^Map \d+:\s*/, '')}
          </button>
        {/each}
      </div>
    {:else if isMap && maps.length}
      <MapPager {maps} bind:index={mapIndex} />
    {:else if anchor?.startsWith('@') && contents}
      <ArticleContents page={anchor as '@articles'} {contents} book={reader.current.book} maps={maps.length} onopen={openArticle} />
    {:else if article}
      <h1 class="doc-title">{title}</h1>
      {#if anchor?.startsWith('conc')}
        {@const a = article}
        <button class="make pressable" onclick={async () => { const id = await db.topicFromIndex(a, indexSubject(a.title).subject); sheet.dismiss(); nav.push({ kind: 'topic', tagId: id }) }}>Make a Topic</button>
      {/if}
      {#if context}
        <p class="context">{context.text}{#if context.link}{' '}<button class="pressable" onclick={() => onLink(context.link!.href)}>{context.link.label}</button>{/if}</p>
      {/if}
      {#if article.html.startsWith('map:')}
        <ChartPicture anchor={article.anchor} title={article.title} />
      {/if}
      <div class="article" onclick={(e) => linkClick(e, onLink)} role="presentation">
        {#each article.html.startsWith('map:') ? [] : blocks(article.html) as b, i}
          {#if b.kind === 'heading'}
            <h4 class:first={i === 0}>{b.el.textContent}</h4>
          {:else if b.kind === 'subheading' && i === 0}
            {#if !context?.byline}<p class="byline">{b.el.textContent}</p>{/if}
          {:else if b.kind === 'subheading'}
            <h5>{b.el.textContent}</h5>
          {:else}
            <div class="prose block">{@html b.el.outerHTML}</div>
          {/if}
        {/each}
      </div>
    {/if}
  </div>
</Sheet>

<style>
  .head { padding: 0 20px 12px; display: flex; flex-direction: column; gap: 12px; }
  .title-row { display: flex; align-items: center; min-height: 40px; }
  h2 { flex: 1; margin: 0; font: var(--t-title2); letter-spacing: -0.01em; }
  .nested h2 { flex: 0 1 auto; max-width: 56%; text-align: center; font: var(--t-headline); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .back, .balance { flex: 1 1 0; min-width: 0; }
  .back { display: flex; align-items: center; height: 44px; margin-left: -12px; color: var(--tint); font: var(--t-body); }
  .back span { margin-left: -4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .arrow { display: grid; place-items: center; width: 40px; height: 44px; color: var(--tint); }
  .close { display: grid; place-items: center; width: 30px; height: 30px; margin-left: 8px; margin-right: -4px; border-radius: 50%; background: var(--fill-2); color: var(--label-2); }
  .content { padding: 4px 20px 32px; }
  .loading { height: 120px; }
  .empty { color: var(--label-2); }
  .note { padding: 14px 0; }
  .note + .note, .mentions + .note, .places + .note { box-shadow: 0 -0.5px 0 var(--separator); }
  .note:first-child { padding-top: 4px; }
  .places { display: flex; flex-wrap: wrap; gap: 8px; padding: 6px 0 14px; --ink: var(--tint); }
  :global([data-theme='dark']) .places { --ink: color-mix(in srgb, var(--tint) 65%, white); }
  .places.first { padding-bottom: 2px; }
  .place-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 32px;
    padding: 0 12px 0 10px;
    border-radius: 16px;
    background: var(--fill-3);
    color: var(--label);
    font: 500 14px/18px var(--font-ui);
  }
  .place-chip :global(svg) { color: var(--ink); flex: none; }
  .mentions h3, .list h3 { font: var(--t-footnote); text-transform: uppercase; letter-spacing: 0.02em; color: var(--tint); margin: 6px 0 8px; }
  .list h3 { margin-top: 18px; }
  .list h3.first { margin-top: 2px; }
  .mention { display: flex; flex-direction: column; gap: 2px; width: 100%; text-align: left; padding: 6px 0 12px; }
  .mention strong { font: var(--t-subhead); font-weight: 600; }
  .mention span { font: var(--t-subhead); color: var(--label-2); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .mark { padding: 8px 0 10px; }
  .lead { font: var(--t-caption); color: var(--label-2); margin-bottom: 2px; }
  .phrase { font-style: italic; color: var(--label-2); font-size: 15px; line-height: 1.4; }
  .footnote { font-size: 17px; line-height: 1.5; }
  .peek { margin: 8px 0 4px; }
  .peek p { margin: 0; padding-left: 14px; box-shadow: inset 2px 0 0 var(--separator-opaque); font-size: 17px; line-height: 1.5; }
  .peek button { display: block; margin: 6px 0 0 auto; font: var(--t-subhead); }
  .list { display: flex; flex-direction: column; }
  /* List rows press like table cells, the highlight running to the sheet's edges. */
  .item { position: relative; display: flex; align-items: baseline; width: calc(100% + 40px); margin: 0 -20px; text-align: left; padding: 12px 20px; font: var(--t-body); }
  .item + .item::before { content: ''; position: absolute; top: 0; left: 20px; right: 0; height: 0.5px; background: var(--separator); }
  .no { width: 32px; flex: none; font: var(--t-subhead); color: var(--label-2); }
  .doc-title { font: var(--t-title2); letter-spacing: -0.01em; margin: 0 0 6px; }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .context { margin: 0 0 14px; font: var(--t-subhead); color: var(--label-2); }
  .context button { font: inherit; font-weight: 600; color: var(--tint); }
  .make { display: block; margin-bottom: 14px; padding: 10px 16px; border-radius: 12px; background: var(--fill-3); color: var(--tint); font: var(--t-headline); }
  .article h4 { font: var(--t-headline); margin: 24px 0 0; }
  .article h4.first { margin-top: 0; }
  .article h5 { font: italic 400 17px/1.45 var(--font-ui); margin: 16px 0 0; }
  .article .byline { font: italic var(--t-subhead); color: var(--label-2); margin: 0 0 10px; }
  .article .block { margin-top: 10px; }
  .article h4 + .block, .article h5 + .block { margin-top: 6px; }
  .article :global(table) { width: 100%; border-collapse: collapse; font: var(--t-subhead); }
  .article :global(td), .article :global(th) { padding: 6px 8px 6px 0; vertical-align: top; text-align: left; border-bottom: 0.5px solid var(--separator); }
  .article :global(tr:first-child td) { color: var(--tint); font-weight: 600; }
  .article :global(ul), .article :global(ol) { padding-left: 20px; margin: 0; }
</style>
