<script lang="ts">
  // Opens the Files picker for a file. iOS filters strictly by `accept` and doesn't map EPUBs reliably, so Bibles are
  // picked with no filter and the importer says if it can't read one. With no children it's only the picker, which a
  // table Row opens with pick(), so the row looks and presses like its neighbours.
  import type { Snippet } from 'svelte'
  let { onpick, onpickall, children, row = true, accept }: {
    onpick?: (file: File) => void
    /** Several files may be picked at once; they all come here. */
    onpickall?: (files: File[]) => void
    children?: Snippet
    /** A table row (Settings); false for a free-standing button (Welcome). */
    row?: boolean
    accept?: string
  } = $props()
  let input: HTMLInputElement
  export function pick() {
    input.click()
  }
</script>

{#if children}<button class:picker={row} class:cell={row} class="pressable" onclick={pick}>{@render children()}</button>{/if}
<input
  bind:this={input}
  type="file"
  {accept}
  multiple={!!onpickall}
  hidden
  onchange={() => {
    const files = [...(input.files ?? [])]
    input.value = ''
    if (files.length === 0) return
    if (onpickall) onpickall(files)
    else onpick?.(files[0])
  }}
/>

<style>
  .picker { position: relative; display: block; width: 100%; text-align: left; }
</style>
