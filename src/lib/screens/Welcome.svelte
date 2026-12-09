<script lang="ts">
  // First run: nothing to read until the owner adds a Bible they own. No decoration; one line and one button.
  import { nav } from '../nav.svelte'
  import ImportButton from '../ui/ImportButton.svelte'
</script>

<div class="welcome">
  <h1>Add a Bible to start reading</h1>
  <p>Import the EPUB of a translation you own, such as the ESV or NIV. It stays on this device.</p>
  <ImportButton onpick={(file) => nav.open({ kind: 'import', file })}>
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
    background: var(--tint);
    color: #fff;
    font: var(--t-headline);
  }
  :global([data-theme='dark']) .button { color: #000; }
</style>
