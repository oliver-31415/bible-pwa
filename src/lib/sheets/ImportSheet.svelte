<script lang="ts">
  // Naming a picked Bible, then its progress. The names are suggested from the file; a known translation gets its
  // proper name rather than the edition's.
  import { onMount } from 'svelte'
  import Sheet from '../ui/Sheet.svelte'
  import { importer, suggestNames } from '../importer.svelte'
  import { reader } from '../reader.svelte'

  let { file, onclose }: { file: File; onclose: () => void } = $props()
  let abbreviation = $state('')
  let name = $state('')
  let ready = $state(false)
  let sheet: Sheet

  onMount(async () => {
    importer.reset()
    const s = await suggestNames(file)
    abbreviation = s.abbreviation
    name = s.name
    ready = true
  })

  const taken = $derived((reader.translations ?? []).some((t) => t.abbreviation.toLowerCase() === abbreviation.trim().toLowerCase()))
  const job = $derived(importer.state)
  const running = $derived(job.stage === 'running')
</script>

<Sheet bind:this={sheet} onclose={onclose}>
  {#snippet header()}
    <div class="top">
      <button class="pressable tint" onclick={() => sheet.dismiss()}>{job.stage === 'done' ? 'Done' : 'Cancel'}</button>
      <h2>Add Bible</h2>
      <button
        class="pressable tint strong"
        disabled={!ready || running || job.stage === 'done' || taken || !abbreviation.trim() || !name.trim()}
        onclick={() => importer.run(file, abbreviation.trim(), name.trim())}
      >Import</button>
    </div>
  {/snippet}
  <div class="body">
    {#if job.stage === 'running'}
      <div class="progress">
        <p>{job.step}…</p>
        <div class="track"><div class="fill" style:width="{Math.round(job.progress * 100)}%"></div></div>
        <p class="secondary small">Large study Bibles take a minute or two. Keep the app open.</p>
      </div>
    {:else if job.stage === 'done'}
      <p class="done">{job.abbreviation} is ready.</p>
    {:else}
      <div class="fields">
        <label>
          <span>Short name</span>
          <input bind:value={abbreviation} autocapitalize="characters" autocomplete="off" />
        </label>
        <label>
          <span>Full name</span>
          <input bind:value={name} autocomplete="off" />
        </label>
      </div>
      {#if taken}<p class="error">You already have a Bible called that.</p>{/if}
      {#if job.stage === 'failed'}<p class="error">{job.message}</p>{/if}
      <p class="secondary small">{file.name}</p>
    {/if}
  </div>
</Sheet>

<style>
  .top { display: flex; align-items: center; justify-content: space-between; padding: 4px 16px 10px; }
  .top h2 { font: var(--t-headline); margin: 0; }
  .top button { font: var(--t-body); min-height: 44px; }
  .strong { font-weight: 600 !important; }
  .body { padding: 8px 16px 24px; }
  .fields { background: var(--cell); border-radius: var(--r-group); overflow: hidden; }
  label { position: relative; display: flex; align-items: center; gap: 12px; padding: 0 16px; min-height: 48px; }
  label + label::before { content: ''; position: absolute; top: 0; left: 16px; right: 0; height: 0.5px; background: var(--separator); }
  label span { width: 92px; flex: none; color: var(--label-2); }
  input { flex: 1; border: 0; outline: 0; background: transparent; font: var(--t-body); padding: 12px 0; }
  .error { color: var(--red); font: var(--t-footnote); margin: 8px 16px 0; }
  .small { font: var(--t-footnote); margin: 10px 16px 0; }
  .progress p { margin: 0 0 10px; }
  .track { height: 4px; border-radius: 2px; background: var(--fill); overflow: hidden; }
  .fill { height: 100%; background: var(--tint); transition: width 0.3s; }
  .done { font: var(--t-body); margin: 8px 0; }
</style>
