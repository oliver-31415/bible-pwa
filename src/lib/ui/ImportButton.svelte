<script lang="ts">
  // Opens the Files picker for a Bible file. iOS can't filter by EPUB reliably, so any file is accepted and the
  // importer says if it can't read it.
  import type { Snippet } from 'svelte'
  let { onpick, children }: { onpick: (file: File) => void; children: Snippet } = $props()
  let input: HTMLInputElement
</script>

<button class="pressable" onclick={() => input.click()}>{@render children()}</button>
<input
  bind:this={input}
  type="file"
  accept=".epub,.xml,.zip,application/epub+zip,application/xml,text/xml,application/zip"
  hidden
  onchange={() => {
    const f = input.files?.[0]
    input.value = ''
    if (f) onpick(f)
  }}
/>
