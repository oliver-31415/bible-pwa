<script lang="ts">
  // The app shell: the reader at the bottom of a stack of pushed screens, each sliding in from the right and
  // following a swipe from the left edge back, as in UINavigationController; one sheet at a time above that; then
  // alerts and toasts.
  import { onMount, untrack } from 'svelte'
  import { nav, type Screen } from './lib/nav.svelte'
  import { reader } from './lib/reader.svelte'
  import { db } from './lib/db/client.svelte'
  import { applyTheme, setStatusBar, settings } from './lib/settings.svelte'
  import { latestDraft } from './lib/drafts'
  import { after, mark, markWorker } from './lib/launch'
  import Reader from './lib/reader/Reader.svelte'
  import Welcome from './lib/screens/Welcome.svelte'
  import Library from './lib/screens/Library.svelte'
  import TopicScreen from './lib/screens/TopicScreen.svelte'
  import SearchScreen from './lib/screens/SearchScreen.svelte'
  import SettingsScreen from './lib/screens/SettingsScreen.svelte'
  import AtlasScreen from './lib/screens/AtlasScreen.svelte'
  import FamilyScreen from './lib/screens/FamilyScreen.svelte'
  import PeopleScreen from './lib/screens/PeopleScreen.svelte'
  import Sheets from './lib/sheets/Sheets.svelte'
  import Overlays from './lib/ui/Overlays.svelte'

  applyTheme()
  $effect(() => {
    void settings.value
    void settings.dark
    const depth = nav.stack.length - 1
    const tone = depth === 0 ? 'bar' : (nav.tones[depth] ?? 'bar')
    const dimmed = nav.dimmed
    const grouped = depth > 0 && !!nav.grouped[depth]
    const sheet = !!nav.sheet
    const alert = !!nav.alert
    const bottom = depth > 0 ? nav.bottoms[depth] : undefined
    // After applyTheme's effect has put the new theme's colours on <html>.
    requestAnimationFrame(() => setStatusBar(tone, dimmed, grouped, sheet, alert, bottom))
  })
  // Keep screen on: a wake lock while the app is showing. The system drops it when the app is hidden, so it's taken
  // again on return.
  $effect(() => {
    if (!settings.value.keepAwake || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let live = true
    const take = () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return
      navigator.wakeLock.request('screen').then((l) => { if (live) lock = l; else l.release() }).catch(() => {})
    }
    take()
    document.addEventListener('visibilitychange', take)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', take)
      lock?.release().catch(() => {})
    }
  })
  onMount(async () => {
    reader.start()
    // Ask the browser to keep the database through storage pressure; installed web apps are usually granted it.
    navigator.storage?.persist?.()
    const { persistent, problem, timing } = await db.status()
    markWorker(timing)
    mark('status')
    if (!persistent) {
      nav.confirm(
        problem === 'busy'
          ? {
              title: 'Bible is open somewhere else',
              message: 'Another copy of the app (another tab or window) is using your data. Close it, then try again. Until then nothing you add here will be kept.',
              actions: [{ label: 'Not Now', role: 'cancel' }, { label: 'Try Again', run: () => location.reload() }],
            }
          : {
              title: 'Storage isn’t available',
              message: 'This browser won’t let the app keep data (a private window, perhaps), so nothing you add will be kept.',
              actions: [{ label: 'OK', role: 'cancel' }],
            },
      )
      return
    }
    remindBackup()
    checkHealth()
    offerDraft()
  })

  /** A note being written when iOS ended the app: offer it back, in the editor it was in. */
  function offerDraft() {
    const d = latestDraft()
    if (!d) return
    const w = d.where
    // Once the chapter is on screen and the app is in front, so the offer isn't spent on a blank or hidden page.
    const offer = () => nav.say('Your unsaved note was kept', {
      label: 'Open',
      run: () => {
        reader.jumpTo(w.book, w.chapter, w.start, false, w.end)
        nav.open({ kind: 'annotate', book: w.book, chapter: w.chapter, start: w.start, end: w.end, passageId: w.passageId, focusNote: true })
      },
    })
    after('text', () => setTimeout(function show() {
      if (document.visibilityState === 'visible') offer()
      else document.addEventListener('visibilitychange', show, { once: true })
    }, 900))
  }

  /** Once a week, after startup settles, SQLite checks the database file; if it's damaged, say so while the notes can still be saved. */
  function checkHealth() {
    const last = Number(localStorage.getItem('bible.healthChecked') ?? 0)
    if (Date.now() - last < 7 * 24 * 3600 * 1000) return
    setTimeout(async () => {
      const ok = await db.healthy().catch(() => true)
      localStorage.setItem('bible.healthChecked', String(Date.now()))
      if (ok) return
      nav.confirm({
        title: 'Your data may be damaged',
        message: 'The app found a problem in its storage. Back up your notes now, then remove and re-add your Bibles if anything looks wrong.',
        actions: [{ label: 'Later', role: 'cancel' }, { label: 'Back Up', run: () => nav.push({ kind: 'settings' }) }],
      })
    }, 8000)
  }

  /** One quiet reminder when there are notes and no backup for a month: they exist nowhere else. */
  async function remindBackup() {
    const last = Number(localStorage.getItem('bible.lastBackup') ?? 0)
    const asked = Number(localStorage.getItem('bible.backupReminded') ?? 0)
    const month = 30 * 24 * 3600 * 1000
    if (Date.now() - last < month || Date.now() - asked < month) return
    const study = await db.exportStudy()
    if (study.passages.length + study.highlights.length < 5) return
    localStorage.setItem('bible.backupReminded', String(Date.now()))
    setTimeout(() => nav.say('Your notes live only on this phone', { label: 'Back Up', run: () => nav.push({ kind: 'settings' }) }), 4000)
  }

  // The verse the study sheet is on, kept in view above it.
  let reveal = $state<{ book: number; chapter: number; verse: number } | null>(null)
  let draft = $state<{ start: number; end: number; seed?: string } | null>(null)
  let selection = $state(new Set<number>())

  $effect(() => {
    const s = nav.sheet
    const stepped = nav.studyVerse
    if (s?.kind === 'study' && s.ref) {
      reveal = { ...s.ref, verse: stepped ?? s.place?.verse ?? s.start }
      // The selection follows the sheet's arrows; a sheet opened from a footnote marker has none and gets none.
      if (stepped != null && untrack(() => selection.size) > 0) selection = new Set([stepped])
    } else if (!s) reveal = null
  })

  // --- the interactive edge swipe back ---
  let width = $state(400)
  let swipe = $state<number | null>(null)
  let settling = $state(false)
  let start: { x: number; y: number; t: number } | null = null

  function down(e: PointerEvent) {
    if (nav.stack.length < 2 || nav.sheet || e.clientX > 24) return
    start = { x: e.clientX, y: e.clientY, t: e.timeStamp }
  }
  function move(e: PointerEvent) {
    if (!start) return
    const dx = e.clientX - start.x
    if (swipe == null) {
      // A dead zone first, so a slightly angled scroll near the edge doesn't nudge the screen sideways.
      if (Math.abs(dx) < 8 && Math.abs(e.clientY - start.y) < 8) return
      if (Math.abs(e.clientY - start.y) > Math.abs(dx)) {
        start = null
        return
      }
    }
    swipe = Math.max(0, dx)
  }
  function up(e: PointerEvent) {
    if (!start || swipe == null) {
      start = null
      return
    }
    const v = (e.clientX - start.x) / Math.max(1, e.timeStamp - start.t)
    const back = swipe > width * 0.4 || v > 0.5
    start = null
    settling = true
    swipe = back ? width : 0
    setTimeout(() => {
      if (back) nav.pop(false, false)
      swipe = null
      settling = false
    }, 280)
  }

  // iOS took the gesture (or it was interrupted): snap back, never pop.
  function cancel() {
    if (!start) return
    start = null
    if (swipe == null) return
    settling = true
    swipe = 0
    setTimeout(() => {
      swipe = null
      settling = false
    }, 280)
  }

  const screens = $derived(nav.stack.slice(1))
  // Unknown until the database answers: show neither the reader nor Welcome, just the page colour.
  const loading = $derived(reader.translations == null)
  // A start that takes more than a moment says so, rather than leaving an empty page.
  let starting = $state(true)
  let slow = $state(false)
  onMount(() => {
    const t = setTimeout(() => (slow = true), 800)
    setTimeout(() => (starting = false), 30_000)
    const done = () => { clearTimeout(t); starting = false }
    after('text', done)
    after('welcome', done)
  })
  const hasBibles = $derived((reader.translations?.length ?? 0) > 0)

  function offset(i: number) {
    // The top screen follows the finger; the one beneath slides in from a third of the way left.
    const top = i === screens.length - 1
    const under = i === screens.length - 2
    if (nav.popping) return top ? 'translateX(100%)' : under ? 'translateX(0)' : 'translateX(-30%)'
    if (swipe == null) return top ? 'translateX(0)' : 'translateX(-30%)'
    if (top) return `translateX(${swipe}px)`
    if (under) return `translateX(${-30 + (30 * swipe) / width}%)`
    return 'translateX(-30%)'
  }
  const readerShift = $derived(
    screens.length === 0 || (screens.length === 1 && nav.popping) ? 0
      : screens.length === 1 && swipe != null ? -30 + (30 * swipe) / width : -30,
  )
</script>

<svelte:window onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={cancel} />

<div class="app" bind:clientWidth={width}>
  <div class="layer base" class:settling class:dragging={swipe != null && !settling} style:transform="translateX({readerShift}%)">
    {#if loading}
    {:else if hasBibles}
      <Reader {reveal} bind:draft bind:selection />
    {:else}
      <Welcome />
    {/if}
  </div>
  {#each screens as screen, i (i)}
    <div class="layer pushed" class:settling class:dragging={swipe != null && !settling} style:transform={offset(i)}>
      {#if screen.kind === 'library'}<Library tab={screen.tab} />
      {:else if screen.kind === 'topic'}<TopicScreen tagId={screen.tagId} />
      {:else if screen.kind === 'search'}<SearchScreen query={screen.query} />
      {:else if screen.kind === 'settings'}<SettingsScreen />
      {:else if screen.kind === 'atlas'}<AtlasScreen book={screen.book} chapter={screen.chapter} place={screen.place} places={screen.places} title={screen.title} journey={screen.journey} stop={screen.stop} era={screen.era} lands={screen.lands} stage={screen.stage} />
      {:else if screen.kind === 'people'}<PeopleScreen book={screen.book} chapter={screen.chapter} relate={screen.relate} />
      {:else if screen.kind === 'family'}<FamilyScreen chart={screen.chart} person={screen.person} question={screen.question} other={screen.with} />
      {/if}
    </div>
  {/each}
  {#if starting && slow}
    <div class="opening" role="status"><span class="spinner"></span>Opening…</div>
  {/if}
  <Sheets />
  <Overlays />
</div>

<style>
  .app { position: absolute; inset: 0; overflow: hidden; background: #000; }
  .layer { position: absolute; inset: 0; background: var(--bg); transition: transform 0.38s var(--ease-ios); will-change: transform; }
  .layer.dragging { transition: none; }
  .layer.settling { transition: transform 0.28s var(--ease-out); }
  /* pan-y: vertical scrolling stays native, so iOS leaves the sideways edge swipe to us. */
  .pushed { box-shadow: -8px 0 30px rgba(0, 0, 0, 0.18); animation: push 0.42s var(--ease-ios); touch-action: pan-y; }
  @keyframes push { from { transform: translateX(100%); } }
  .opening {
    position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 14px; color: var(--label-2); font: var(--t-footnote); pointer-events: none; animation: fade-in 0.3s;
  }
  .spinner {
    width: 22px; height: 22px; border-radius: 50%; border: 2.5px solid var(--fill); border-top-color: var(--label-2);
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes fade-in { from { opacity: 0; } }
</style>
