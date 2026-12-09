<script lang="ts">
  // Settings, as an iOS grouped table: the Bibles (and which one the app opens in), backup and restore of the
  // owner's study data in the Android app's format, and appearance.
  import { Plus, Download, Upload, Check } from '@lucide/svelte'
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
  import type { Translation } from '../types'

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
        return
      } catch {
        return
      }
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = name
    a.click()
  }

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
</script>

<Page title="Settings" grouped>
  <Group header="Bibles">
    {#if choosable}
      <Row title="Last read" subtitle="Opens in whichever Bible you read last" onclick={() => settings.update({ defaultTranslation: 0 })}>
        {#snippet trailing()}{#if s.defaultTranslation === 0}<Check size={20} strokeWidth={2.6} class="check" />{/if}{/snippet}
      </Row>
    {/if}
    {#each translations as t (t.id)}
      <Row title={t.abbreviation} subtitle={t.name} onclick={choosable ? () => settings.update({ defaultTranslation: t.id }) : undefined}>
        {#snippet trailing()}
          {#if choosable && s.defaultTranslation === t.id}<Check size={20} strokeWidth={2.6} class="check" />{/if}
          <button class="remove pressable" onclick={(e) => { e.stopPropagation(); remove(t) }}>Remove</button>
        {/snippet}
      </Row>
    {/each}
    <ImportButton onpick={(file) => nav.open({ kind: 'import', file })}>
      <span class="cell add"><Plus size={20} strokeWidth={2.4} />Add Bible</span>
    </ImportButton>
  </Group>

  <Group header="Backup" footer="Your topics, notes and highlights, in the same format as the Android app. Bibles aren’t included; add them again from their files.">
    <Row title="Back Up" tinted onclick={backup}>
      {#snippet leading()}<Upload size={20} strokeWidth={2} />{/snippet}
    </Row>
    <ImportButton onpick={restore}>
      <span class="cell add"><Download size={20} strokeWidth={2} />Restore</span>
    </ImportButton>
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

  <p class="about">Your Bibles and notes stay on this device. To keep the app, use Share › Add to Home Screen in Safari.</p>
</Page>

<style>
  :global(.check) { color: var(--tint); }
  .remove { color: #ff3b30; font: var(--t-subhead); padding: 8px 0 8px 12px; }
  .cell { position: relative; display: flex; align-items: center; background: var(--cell); }
  .add { gap: 12px; width: 100%; min-height: 44px; padding: 10px 16px; color: var(--tint); font: var(--t-body); }
  .add::before, .padded::before, .colours::before { content: ''; position: absolute; top: 0; left: 16px; right: 0; height: 0.5px; background: var(--separator); }
  .padded { padding: 10px 16px; display: block; }
  .colours { justify-content: space-between; padding: 12px 16px; }
  .swatch { width: 30px; height: 30px; border-radius: 50%; }
  .swatch.on { box-shadow: 0 0 0 2px var(--cell), 0 0 0 4px var(--label); }
  .about { font: var(--t-footnote); color: var(--label-2); margin: 0 32px 24px; text-align: center; }
  :global(.group > button:first-child .cell::before) { display: none; }
</style>
