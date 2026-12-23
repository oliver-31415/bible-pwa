<script lang="ts">
  // How scripture is set: size (with a live preview of the verse being read), face, spacing, margins, and the
  // things on the page that some readers won't want, each switchable.
  import { onMount } from 'svelte'
  import Sheet from '../ui/Sheet.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Toggle from '../ui/Toggle.svelte'
  import { settings, FONTS, SPACING, MARGINS, type LineSpacing, type Margins, type Settings } from '../settings.svelte'
  import { db } from '../db/client.svelte'
  import { reader } from '../reader.svelte'
  import { glueDashes } from '../reader/ChapterView.svelte'

  let { onclose }: { onclose: () => void } = $props()
  // Shown only until the verse being read loads; no scripture is bundled with the app.
  let sample = $state('The text you read will be set like this, at this size and spacing.')

  onMount(async () => {
    const t = reader.translation
    if (!t) return
    const v = (await db.range(t.id, reader.current.book, reader.current.chapter, reader.visibleVerse, reader.visibleVerse))[0]
    if (v) sample = v.text.replace(/\n/g, ' ')
  })

  const s = $derived(settings.value)
  const set = (c: Partial<Settings>) => settings.update(c)
  const switches: [string, keyof Settings][] = [
    ['Verse numbers', 'verseNumbers'],
    ['Section headings', 'headings'],
    ['Footnote markers', 'footnoteMarkers'],
    ['Place names linked to the map', 'placeLinks'],
    ['People’s names linked to their family', 'personLinks'],
    ['Your notes and topics', 'marginNotes'],
    ['Links in your notes', 'noteLinks'],
    ['Book introduction link', 'introLink'],
    ['Study button when selecting', 'studyButton'],
  ]
</script>

<Sheet {onclose} full>
  {#snippet header()}<h2>Reading</h2>{/snippet}
  <div class="body">
    <p class="sample reading" style:font-family={settings.readingFamily()} style:font-size="{19 * s.textScale * (s.font === 'garamond' ? 1.1 : 1)}px" style:line-height={SPACING[s.spacing].factor}>{glueDashes(sample)}</p>

    <div class="group">
      <div class="label"><span>Size · {Math.round(s.textScale * 100)}%</span>{#if s.textScale !== 1}<button class="pressable tint" onclick={() => set({ textScale: 1 })}>Reset</button>{/if}</div>
      <div class="slider">
        <span class="a small">A</span>
        <input type="range" aria-label="Text size" aria-valuetext="{Math.round(s.textScale * 100)}%" min="0.8" max="1.6" step="0.05" value={s.textScale} style:--value="{((s.textScale - 0.8) / 0.8) * 100}%" oninput={(e) => set({ textScale: Number((e.currentTarget as HTMLInputElement).value) })} />
        <span class="a large">A</span>
      </div>
    </div>

    <div class="group">
      <div class="label">Font</div>
      <div class="fonts">
        {#each FONTS as f}
          <button class="font pressable" class:on={s.font === f.id} aria-pressed={s.font === f.id} onclick={() => set({ font: f.id })}>
            <span style:font-family={f.family}>Aa</span>
            <small>{f.label}</small>
          </button>
        {/each}
      </div>
    </div>

    <div class="group">
      <div class="label">Line spacing</div>
      <Segmented options={Object.keys(SPACING) as LineSpacing[]} value={s.spacing} label={(k) => SPACING[k].label} onchange={(k) => set({ spacing: k })} />
    </div>

    <div class="group">
      <div class="label">Margins</div>
      <Segmented options={Object.keys(MARGINS) as Margins[]} value={s.margins} label={(k) => MARGINS[k].label} onchange={(k) => set({ margins: k })} />
    </div>

    <div class="group">
      <div class="label">Show</div>
      <div class="list">
        {#each switches as [label, key]}
          <div class="row">
            <span>{label}</span>
            <Toggle checked={s[key] as boolean} {label} onchange={(v) => set({ [key]: v })} />
          </div>
        {/each}
      </div>
    </div>
  </div>
</Sheet>

<style>
  h2 { font: var(--t-title2); margin: 0; padding: 0 20px 8px; }
  .body { padding: 0 20px 32px; display: flex; flex-direction: column; gap: 20px; }
  .sample { margin: 0; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .group { display: flex; flex-direction: column; gap: 8px; }
  .label { display: flex; justify-content: space-between; font: var(--t-footnote); text-transform: uppercase; letter-spacing: 0.02em; color: var(--label-2); }
  .label button { font: var(--t-subhead); text-transform: none; }
  .slider { display: flex; align-items: center; gap: 12px; }
  .a { font-family: var(--font-ui); color: var(--label-2); }
  .small { font-size: 13px; }
  .large { font-size: 22px; }
  /* UISlider: a 4 pt track filled with the tint up to the value, and a 28 pt white thumb. */
  input[type='range'] {
    flex: 1;
    height: 28px;
    -webkit-appearance: none;
    appearance: none;
    background: transparent;
  }
  input[type='range']::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--tint) var(--value), var(--fill-1) var(--value));
  }
  input[type='range']::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 28px;
    height: 28px;
    margin-top: -12px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 3px 8px rgba(0, 0, 0, 0.15), 0 1px 1px rgba(0, 0, 0, 0.16), 0 0 0 0.5px rgba(0, 0, 0, 0.04);
  }
  .fonts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
  .font { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; height: 72px; border-radius: 14px; background: var(--cell); }
  .font span { font-size: 24px; line-height: 1.1; }
  .font small { font: var(--t-caption); color: var(--label-2); }
  .font.on { box-shadow: inset 0 0 0 2px var(--tint); }
  .font.on small { color: var(--tint); }
  .list { background: var(--cell); border-radius: var(--r-group); }
  .row { position: relative; display: flex; align-items: center; justify-content: space-between; min-height: 48px; padding: 6px 16px; font: var(--t-body); }
  /* Inset separators, as in every other table. */
  .row + .row::before { content: ''; position: absolute; top: 0; left: 16px; right: 0; height: 0.5px; background: var(--separator); }
</style>
