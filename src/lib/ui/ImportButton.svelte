<script lang="ts">
  // Opens the Files picker for a file. iOS filters strictly by `accept` and doesn't map EPUBs reliably, so Bibles are
  // picked with no filter and the importer says if it can't read one. Fills its row, so it lines up with the table's other cells.
  import type { Snippet } from 'svelte'
  let { onpick, children, row = true, accept }: {
    onpick: (file: File) => void
    children: Snippet
    /** A table row (Settings); false for a free-standing button (Welcome). */
    row?: boolean
    accept?: string
  } = $props()
  let input: HTMLInputElement
</script>

<button class:picker={row} class:cell={row} class="pressable" onclick={() => input.click()}>{@render children()}</button>
<input
  bind:this={input}
  type="file"
  {accept}
  hidden
  onchange={() => {
    const f = input.files?.[0]
    input.value = ''
    if (f) onpick(f)
  }}
/>

<style>
  .picker { position: relative; display: block; width: 100%; text-align: left; }
</style>
