<script lang="ts">
  // A small form as iOS presents one (Reminders' "New List"): a sheet whose bar holds Cancel, the title and a bold
  // confirm button, so the actions never sit under the keyboard; the fields go below in grouped cells.
  import type { Snippet } from 'svelte'
  import Sheet from './Sheet.svelte'

  let { title, confirm, canConfirm, onconfirm, onclose, dirty, children }: {
    title: string
    confirm: string
    canConfirm: boolean
    /** Returns false to keep the sheet open. */
    onconfirm: () => Promise<boolean | void> | boolean | void
    onclose: () => void
    dirty?: () => boolean
    children: Snippet
  } = $props()
  let sheet: Sheet

  async function go() {
    if (!canConfirm) return
    if ((await onconfirm()) !== false) sheet.dismiss()
  }
</script>

<Sheet bind:this={sheet} {onclose} {dirty}>
  {#snippet header()}
    <div class="bar">
      <button class="pressable" onclick={() => sheet.dismiss()}>Cancel</button>
      <h2>{title}</h2>
      <button class="pressable strong" disabled={!canConfirm} onclick={go}>{confirm}</button>
    </div>
  {/snippet}
  <div class="body">{@render children()}</div>
</Sheet>

<style>
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 16px 8px; min-height: 44px; }
  .bar h2 { font: var(--t-headline); margin: 0; flex: 1; text-align: center; }
  .bar button { font: var(--t-body); color: var(--tint); min-width: 64px; min-height: 44px; }
  .bar button:first-child { text-align: left; }
  .bar button:last-child { text-align: right; }
  .strong { font-weight: 600 !important; }
  .body { padding: 8px 16px 28px; display: flex; flex-direction: column; gap: 10px; }
  .body :global(.field) {
    display: block;
    width: 100%;
    border: 0;
    outline: 0;
    border-radius: var(--r-group);
    background: var(--cell);
    padding: 12px 16px;
    font: var(--t-body);
    resize: none;
  }
  .body :global(.hint) { font: var(--t-footnote); color: var(--label-2); margin: -4px 16px 4px; }
</style>
