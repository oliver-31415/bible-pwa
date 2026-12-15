<script lang="ts">
  // Settings, as an iOS grouped table: the Bibles (and which one the app opens in), search and its chronological order, backup
  // and restore of the owner's study data in the Android app's format, and appearance.
  import { onMount } from 'svelte'
  import { launches, seconds, total } from '../launch'
  import { Plus, Download, Upload, Check, Ellipsis, Trash2 } from '@lucide/svelte'
  import Menu from '../ui/Menu.svelte'
  import Page from '../ui/Page.svelte'
  import Group from '../ui/Group.svelte'
  import Row from '../ui/Row.svelte'
  import Toggle from '../ui/Toggle.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import ImportButton from '../ui/ImportButton.svelte'
  import { db } from '../db/client.svelte'
  import { nav } from '../nav.svelte'
  import { reader } from '../reader.svelte'
  import { settings, ACCENTS, type ThemeMode } from '../settings.svelte'
  import { exportBackup, parseBackup } from '../data/backup'
  import { download, ensureOriginal, originalStatus, refreshOriginalStatus, removeOriginal } from '../original/client.svelte'
  import type { Translation } from '../types'
  import { DATINGS } from '../data/searchFilters'

  const s = $derived(settings.value)
  const translations = $derived(reader.translations ?? [])
  const choosable = $derived(translations.length > 1)

  function remove(t: Translation) {
    nav.confirm({
      title: `Remove ${t.abbreviation}?`,
      message: 'Your notes, topics and highlights stay; they belong to the verses, not the translation.',
      actions: [
        { label: 'Cancel', role: 'cancel' },
        { label: 'Remove', role: 'destructive', run: () => reader.deleteTranslation(t.id) },
      ],
    })
  }

  async function backup() {
    const data = await db.exportStudy()
    const json = exportBackup({
      tags: data.tags,
      passages: data.passages.map((p) => ({ ...p, tagIds: data.links.filter((l) => l.passageId === p.id).map((l) => l.tagId) })),
      highlights: data.highlights,
    })
    const name = `bible-study-${new Date().toISOString().slice(0, 10)}.json`
    const file = new File([json], name, { type: 'application/json' })
    // The share sheet offers "Save to Files"; where it can't share files, download instead.
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name })
        markBackedUp()
        return
      } catch (e) {
        // Cancelled: done. Refused (the tap no longer counted): fall through to a download.
        if ((e as Error).name === 'AbortError') return
      }
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    markBackedUp()
  }

  let lastBackup = $state(Number(localStorage.getItem('bible.lastBackup') ?? 0))
  function markBackedUp() {
    lastBackup = Date.now()
    try {
      localStorage.setItem('bible.lastBackup', String(lastBackup))
    } catch {
      // Private browsing.
    }
  }
  // How much the app keeps on this device, and whether the browser has promised not to clear it under pressure.
  let stored = $state('')
  onMount(async () => {
    // Asked again rather than only checked: iOS may grant protection later than the request made at launch.
    const keep = async () => (await navigator.storage?.persisted?.().catch(() => false)) || (await navigator.storage?.persist?.().catch(() => false))
    const [estimate, kept] = await Promise.all([navigator.storage?.estimate?.().catch(() => null), keep()])
    const mb = estimate?.usage ? `${Math.max(1, Math.round(estimate.usage / 1e6))} MB` : null
    stored = kept
      ? ` Stored on this device${mb ? ` (${mb})` : ''}, protected from being cleared.`
      : ` Stored on this device${mb ? ` (${mb})` : ''}. The system may clear it if space runs very low, so back up now and then.`
  })
  const backedUp = $derived(lastBackup ? `Last backed up ${new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(lastBackup)}. ` : '')

  async function restore(file: File) {
    try {
      const parsed = parseBackup(await file.text())
      const r = await db.restoreStudy(parsed)
      nav.say(`Added ${r.topics} topics, ${r.passages} notes and passages, ${r.highlights} highlights`)
    } catch (e) {
      nav.confirm({ title: 'Couldn’t restore', message: (e as Error).message, actions: [{ label: 'OK', role: 'cancel' }] })
    }
  }

  const themes: ThemeMode[] = ['system', 'light', 'dark']
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  // How long the app has taken to open, step by step: for telling a slow phone from a slow app.
  const lastStart = launches().map(total).find((t) => t != null) ?? null
  const STEPS: [string, string][] = [
    ['main', 'Page'], ['worker', 'Database started'], ['sqlite', 'SQLite loaded'], ['storage', 'Storage opened'],
    ['ready', 'Database ready'], ['status', 'App told'], ['bibles', 'Bibles listed'], ['text', 'Chapter shown'], ['welcome', 'Welcome shown'],
  ]
  function showLaunches() {
    const lines = launches().map((l) => {
      const when = new Date(l.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      const steps = STEPS.filter(([k]) => k in l.steps).sort((a, b) => l.steps[a[0]] - l.steps[b[0]]).map(([k, name]) => `${name} ${seconds(l.steps[k])}`)
      if (l.steps.tries > 1) steps.push(`storage took ${l.steps.tries} tries`)
      return `${when}: ${steps.join(', ')}`
    })
    nav.confirm({ title: 'Recent starts', message: lines.join('\n\n'), actions: [{ label: 'OK', role: 'cancel' }] })
  }
  let biblePicker: ImportButton
  let backupPicker: ImportButton

  onMount(() => {
    refreshOriginalStatus().catch(() => {})
  })

  async function downloadOriginal() {
    try {
      await ensureOriginal()
    } catch (e) {
      nav.confirm({
        title: 'Couldn’t download',
        message: e instanceof Error ? e.message : 'The original text couldn’t be downloaded.',
        actions: [{ label: 'OK', role: 'cancel' }],
      })
    }
  }

  function confirmRemoveOriginal() {
    nav.confirm({
      title: 'Remove the Hebrew and Greek?',
      message: 'You can download them again.',
      actions: [
        { label: 'Cancel', role: 'cancel' },
        { label: 'Remove', role: 'destructive', run: () => { removeOriginal().catch(() => {}) } },
      ],
    })
  }

  const origPct = $derived(download.value != null ? Math.round(download.value * 100) : null)
</script>

<Page title="Settings" grouped>
  <Group header="Bibles">
    {#if choosable}
      <Row title="Last read" subtitle="Opens in whichever Bible you read last" onclick={() => settings.update({ defaultTranslation: 0 })}>
        {#snippet trailing()}{#if s.defaultTranslation === 0}<Check size={20} strokeWidth={2.6} class="check" />{/if}{/snippet}
      </Row>
    {/if}
    {#each translations as t (t.id)}
      <Row title={t.abbreviation} subtitle={reader.studyIds.has(t.id) ? `${t.name} · Study notes` : t.name} onclick={choosable ? () => settings.update({ defaultTranslation: t.id }) : undefined}>
        {#snippet trailing()}
          {#if choosable && s.defaultTranslation === t.id}<Check size={20} strokeWidth={2.6} class="check" />{/if}
          <span class="more" role="presentation" onclick={(e) => e.stopPropagation()}>
            <Menu label="{t.abbreviation} options" items={[{ label: `Remove ${t.abbreviation}…`, destructive: true, icon: Trash2, run: () => remove(t) }]}>
              <Ellipsis size={20} strokeWidth={2.2} />
            </Menu>
          </span>
        {/snippet}
      </Row>
    {/each}
    <Row title="Add Bible" tinted onclick={() => biblePicker.pick()}>{#snippet leading()}<Plus size={22} strokeWidth={2.2} />{/snippet}</Row>
    <div class="cell orig-row">
      <div class="orig-text">
        <span class="orig-title">Hebrew &amp; Greek</span>
        {#if origPct != null}
          <div class="orig-prog">
            <div class="orig-bar" class:indeterminate={origPct === 0} role="progressbar" aria-label="Download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={origPct}>
              <span style:width={origPct > 0 ? `${origPct}%` : '35%'}></span>
            </div>
            <span class="orig-sub">{origPct > 0 ? `${origPct}%` : 'Downloading…'}</span>
          </div>
        {:else if !originalStatus.known}
          <span class="orig-sub">&nbsp;</span>
        {:else if originalStatus.installed}
          <span class="orig-sub">{originalStatus.kept ? 'On this phone' : 'Downloaded for this visit only'}</span>
        {:else}
          <span class="orig-sub">For original text and word study · 14 MB</span>
        {/if}
      </div>
      {#if origPct == null && originalStatus.known}
        {#if !originalStatus.installed}
          <button class="orig-btn tint pressable" onclick={downloadOriginal}>Download</button>
        {:else if originalStatus.kept}
          <button class="orig-btn destructive pressable" onclick={confirmRemoveOriginal}>Remove</button>
        {/if}
      {/if}
    </div>
    <ImportButton bind:this={biblePicker} onpickall={(files) => nav.open({ kind: 'import', files })} />
  </Group>

  <Group header="Search">
    <Row title="Correct Misspellings" subtitle="Also searches close spellings of a word the Bible doesn’t have">{#snippet trailing()}<Toggle checked={s.fixSpelling} label="Correct misspellings" onchange={(v) => settings.update({ fixSpelling: v })} />{/snippet}</Row>
    <Row title="Hebrew &amp; Greek Words" subtitle="Lists matching original words above the verses">{#snippet trailing()}<Toggle checked={s.originalInSearch} label="Hebrew and Greek words" onchange={(v) => settings.update({ originalInSearch: v })} />{/snippet}</Row>
  </Group>

  <Group header="Chronological Order" footer="How Search’s Sort › Chronological lists verses. Each book has one approximate date.">
    {#each DATINGS as d (d.id)}
      <Row title={d.title} subtitle={d.about} onclick={() => settings.update({ dating: d.id })}>
        {#snippet trailing()}{#if s.dating === d.id}<Check size={20} strokeWidth={2.6} class="check" />{/if}{/snippet}
      </Row>
    {/each}
  </Group>

  <Group header="Reader">
    <Row title="Ask for a Verse" subtitle="Going to a chapter, pick the verse too">{#snippet trailing()}<Toggle checked={s.pickVerse} label="Ask for a verse" onchange={(v) => settings.update({ pickVerse: v })} />{/snippet}</Row>
    <Row title="Keep Screen On" subtitle="The phone won’t lock while the app is open">{#snippet trailing()}<Toggle checked={s.keepAwake} label="Keep screen on" onchange={(v) => settings.update({ keepAwake: v })} />{/snippet}</Row>
  </Group>

  <Group header="Backup" footer="{backedUp}Your topics, notes and highlights, in the same format as the Android app. Bibles aren’t included; add them again from their files.{stored}">
    <Row title="Back Up" tinted onclick={backup}>
      {#snippet leading()}<Upload size={20} strokeWidth={2} />{/snippet}
    </Row>
    <Row title="Restore" tinted onclick={() => backupPicker.pick()}>{#snippet leading()}<Download size={20} strokeWidth={2} />{/snippet}</Row>
    <ImportButton bind:this={backupPicker} onpick={restore} accept=".json,application/json" />
  </Group>

  <Group header="Appearance">
    <div class="cell padded"><Segmented options={themes} value={s.themeMode} label={(m) => m[0].toUpperCase() + m.slice(1)} onchange={(m) => settings.update({ themeMode: m })} /></div>
    <div class="cell colours">
      {#each ACCENTS as a}
        <button class="swatch" class:on={s.accent === a.hex} aria-label={a.name} style:background={a.hex} onclick={() => settings.update({ accent: a.hex })}></button>
      {/each}
    </div>
    <Row title="Paper Page">{#snippet trailing()}<Toggle checked={s.paper} label="Paper page" onchange={(v) => settings.update({ paper: v })} />{/snippet}</Row>
    <Row title="Pure Black in Dark Mode">{#snippet trailing()}<Toggle checked={s.pureBlack} label="Pure black" onchange={(v) => settings.update({ pureBlack: v })} />{/snippet}</Row>
    <Row title="Reading" subtitle="Size, font, spacing and what shows on the page" chevron onclick={() => nav.open({ kind: 'reading' })} />
  </Group>

  <p class="about">
    {#if installed}Your Bibles and notes stay on this device.
    {:else}Your Bibles and notes stay on this device. In a Safari tab they can be cleared after a week unused; use Share › Add to Home Screen to keep the app.{/if}
  </p>
  {#if lastStart != null}
    <button class="started" onclick={showLaunches}>Last start {seconds(lastStart)}</button>
  {/if}
</Page>

<style>
  :global(.check) { color: var(--tint); }
  .more { display: grid; place-items: center; }
  .cell { position: relative; display: flex; align-items: center; background: var(--cell); }
  .colours::before { content: ''; position: absolute; top: 0; left: 16px; right: 0; height: 0.5px; background: var(--separator); }
  .padded { padding: 10px 16px; display: block; }
  .colours { justify-content: space-between; padding: 12px 16px; }
  .swatch { width: 30px; height: 30px; border-radius: 50%; }
  .swatch.on { box-shadow: 0 0 0 2px var(--cell), 0 0 0 4px var(--label); }
  .about { font: var(--t-footnote); color: var(--label-2); margin: 0 32px 24px; text-align: center; }
  .orig-row { gap: 12px; min-height: 44px; padding: 10px 16px; }
  .orig-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .orig-title { font: var(--t-body); color: var(--label); }
  .orig-sub { font: var(--t-footnote); color: var(--label-2); }
  .orig-prog { display: flex; align-items: center; gap: 8px; margin-top: 3px; }
  .orig-bar { flex: 1; height: 4px; border-radius: 2px; background: var(--fill-2); overflow: hidden; }
  .orig-bar span { display: block; height: 100%; background: var(--tint); transition: width 0.2s; }
  .orig-bar.indeterminate span { animation: slide 1.1s ease-in-out infinite; }
  @keyframes slide {
    0% { transform: translateX(-100%); }
    100% { transform: translateX(300%); }
  }
  .orig-btn { flex: none; font: 500 15px/20px var(--font-ui); min-height: 36px; padding: 6px 0 6px 10px; }
  .orig-btn.destructive { color: var(--red); }
  .started { display: block; margin: 0 auto 24px; padding: 8px 12px; font: var(--t-caption); color: var(--label-2); }
</style>
