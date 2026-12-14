<script lang="ts">
  // Naming the picked Bibles, then their progress. Several can be picked at once; each gets its names suggested from
  // its file (a known translation gets its proper name rather than the edition's), and they import one after another.
  import { onMount } from 'svelte'
  import { Check } from '@lucide/svelte'
  import Sheet from '../ui/Sheet.svelte'
  import { importer, suggestNames } from '../importer.svelte'
  import { reader } from '../reader.svelte'

  let { files, onclose }: { files: File[]; onclose: () => void } = $props()
  type Pick = { file: File; abbreviation: string; name: string }
  let picks = $state<Pick[]>([])
  let ready = $state(false)
  let sheet: Sheet

  onMount(async () => {
    importer.reset()
    // One at a time: each file is read whole to find its title, and study Bibles are large.
    const out: Pick[] = []
    for (const file of files) out.push({ file, ...(await suggestNames(file).catch(() => ({ abbreviation: '', name: '' }))) })
    picks = out
    ready = true
  })

  const key = (s: string) => s.trim().toLowerCase()
  /** Why a pick can't import under its names yet, or null. */
  function problem(i: number) {
    const p = picks[i]
    if (!p.abbreviation.trim() || !p.name.trim()) return 'Give it a short and a full name.'
    if ((reader.translations ?? []).some((t) => key(t.abbreviation) === key(p.abbreviation))) return 'You already have a Bible called that.'
    if (picks.slice(0, i).some((o) => key(o.abbreviation) === key(p.abbreviation))) return 'Another Bible here has that short name.'
    return null
  }
  const problems = $derived(picks.map((_, i) => problem(i)))
  const job = $derived(importer.state)
  const items = $derived(importer.items)
  const started = $derived(items.length > 0)
  const running = $derived(job.stage === 'running')
  const finished = $derived(started && !running)
  const title = $derived(files.length > 1 ? `Add ${files.length} Bibles` : 'Add Bible')

  function start() {
    importer.runAll(picks.map((p) => ({ file: p.file, abbreviation: p.abbreviation.trim(), name: p.name.trim() })))
  }
  function remove(i: number) {
    picks.splice(i, 1)
    if (picks.length === 0) sheet.dismiss()
  }
</script>

<Sheet bind:this={sheet} onclose={onclose}>
  {#snippet header()}
    <div class="top">
      <button class="pressable tint" onclick={() => sheet.dismiss()}>{finished ? 'Done' : started ? 'Close' : 'Cancel'}</button>
      <h2>{title}</h2>
      <button
        class="pressable tint strong"
        disabled={!ready || started || picks.length === 0 || problems.some(Boolean)}
        onclick={start}
      >Import</button>
    </div>
  {/snippet}
  <div class="body">
    {#if started}
      <div class="list">
        {#each items as item, i (i)}
          <div class="item">
            <div class="line">
              <div class="names">
                <span class="abbr">{item.abbreviation}</span>
                <span class="full">{item.name}</span>
              </div>
              <span class="status" class:ok={item.status === 'done'} class:bad={item.status === 'failed'}>
                {#if item.status === 'waiting'}Waiting
                {:else if item.status === 'running' && job.stage === 'running'}{job.step}…
                {:else if item.status === 'done'}<Check size={18} strokeWidth={2.4} aria-label="Ready" />
                {:else if item.status === 'failed'}Not added{/if}
              </span>
            </div>
            {#if item.status === 'running' && job.stage === 'running'}
              <div class="track"><div class="fill" style:width="{Math.round(job.progress * 100)}%"></div></div>
            {/if}
            {#if item.status === 'failed'}<p class="error">{item.message}</p>{/if}
          </div>
        {/each}
      </div>
      {#if running}
        <p class="secondary small">Large study Bibles take a minute or two each. Keep the app open.</p>
      {:else}
        {@const added = items.filter((x) => x.status === 'done').length}
        <p class="secondary small">
          {#if added === items.length}{items.length > 1 ? 'All ready to read.' : `${items[0].abbreviation} is ready.`}
          {:else if added > 0}{added} of {items.length} added. {items.length - added === 1 ? 'The other one couldn’t be read.' : 'The others couldn’t be read.'}
          {:else}Nothing was added.{/if}
        </p>
      {/if}
    {:else if !ready}
      <p class="secondary small">Reading {files.length > 1 ? 'files' : 'file'}…</p>
    {:else}
      {#each picks as p, i (p.file)}
        <div class="pick">
          <div class="fields">
            <label>
              <span>Short name</span>
              <input bind:value={p.abbreviation} autocapitalize="characters" autocomplete="off" />
            </label>
            <label>
              <span>Full name</span>
              <input bind:value={p.name} autocomplete="off" />
            </label>
          </div>
          {#if problems[i]}<p class="error">{problems[i]}</p>{/if}
          <div class="foot">
            <span class="secondary file">{p.file.name}</span>
            {#if picks.length > 1}<button class="pressable tint remove" onclick={() => remove(i)}>Remove</button>{/if}
          </div>
        </div>
      {/each}
    {/if}
  </div>
</Sheet>

<style>
  .top { display: flex; align-items: center; justify-content: space-between; padding: 4px 16px 10px; }
  .top h2 { font: var(--t-headline); margin: 0; }
  .top button { font: var(--t-body); min-height: 44px; }
  .strong { font-weight: 600 !important; }
  .body { padding: 8px 16px 24px; }
  .pick + .pick { margin-top: 22px; }
  .fields, .list { background: var(--cell); border-radius: var(--r-group); overflow: hidden; }
  label { position: relative; display: flex; align-items: center; gap: 12px; padding: 0 16px; min-height: 48px; }
  label + label::before, .item + .item::before {
    content: ''; position: absolute; top: 0; left: 16px; right: 0; height: 0.5px; background: var(--separator);
  }
  label span { width: 92px; flex: none; color: var(--label-2); }
  input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font: var(--t-body); padding: 12px 0; }
  .error { color: var(--red); font: var(--t-footnote); margin: 8px 16px 0; }
  .small { font: var(--t-footnote); margin: 10px 16px 0; }
  .foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 6px 16px 0; min-height: 32px; }
  .file { font: var(--t-footnote); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .remove { font: var(--t-footnote); flex: none; padding: 6px 0; }
  .item { position: relative; padding: 11px 16px; }
  .line { display: flex; align-items: center; gap: 12px; }
  .names { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .abbr { font: var(--t-body); font-weight: 600; }
  .full { font: var(--t-footnote); color: var(--label-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .status { flex: none; font: var(--t-footnote); color: var(--label-2); display: flex; align-items: center; }
  .status.ok { color: var(--tint); }
  .status.bad { color: var(--red); }
  .item .error { margin: 6px 0 0; }
  .track { height: 4px; border-radius: 2px; background: var(--fill); overflow: hidden; margin-top: 9px; }
  .fill { height: 100%; background: var(--tint); transition: width 0.3s; }
</style>
