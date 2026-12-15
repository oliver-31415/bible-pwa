<script lang="ts">
  // First run: nothing to read until the owner adds a Bible they own. No decoration; one line and one button.
  import { nav } from '../nav.svelte'
  import ImportButton from '../ui/ImportButton.svelte'
  import { onMount } from 'svelte'
  import { mark } from '../launch'
  onMount(() => requestAnimationFrame(() => mark('welcome')))
</script>

<div class="welcome">
  <h1>Add a Bible to start reading</h1>
  <p>Import a Bible you own: the EPUB of a translation such as the ESV or NIV, or a Zefania XML file. You can pick several at once. They stay on this device.</p>
  <ImportButton row={false} onpickall={(files) => nav.open({ kind: 'import', files })}>
    <span class="button">Add Bible</span>
  </ImportButton>
</div>

<style>
  .welcome {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 32px;
    text-align: center;
    background: var(--bg);
  }
  h1 { font: var(--t-title2); margin: 0; }
  p { font: var(--t-body); color: var(--label-2); margin: 0 0 8px; max-width: 320px; }
  .button {
    display: inline-block;
    padding: 14px 28px;
    border-radius: 14px;
    background: var(--tint-fill);
    color: #fff;
    font: var(--t-headline);
  }
</style>
