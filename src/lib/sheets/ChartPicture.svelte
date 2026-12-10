<script lang="ts">
  // A chart the study Bible prints as a picture: shown the width of the sheet on white, as printed, so its text
  // stays readable in dark mode too.
  import { db } from '../db/client.svelte'

  let { anchor, title }: { anchor: string; title: string } = $props()
  let url = $state<string | null>(null)
  let missing = $state(false)

  $effect(() => {
    let made: string | null = null
    missing = false
    db.mapImage(anchor).then((img) => {
      if (!img) return (missing = true)
      made = url = URL.createObjectURL(new Blob([img.data as BlobPart], { type: img.type }))
    })
    return () => made && URL.revokeObjectURL(made)
  })
</script>

{#if url}
  <img src={url} alt={title} />
{:else if missing}
  <p class="missing">This chart is a picture. Add the study Bible again to see it.</p>
{/if}

<style>
  img { display: block; width: 100%; height: auto; border-radius: 10px; background: #fff; padding: 8px; box-sizing: border-box; }
  .missing { font: var(--t-subhead); color: var(--label-2); }
</style>
