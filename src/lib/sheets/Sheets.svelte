<script lang="ts">
  // Shows whichever sheet is open. Each sheet animates itself out, then calls nav.close().
  import { nav } from '../nav.svelte'
  import ImportSheet from './ImportSheet.svelte'
  import Navigator from './Navigator.svelte'
  import StudySheet from './StudySheet.svelte'
  import CompareSheet from './CompareSheet.svelte'
  import AnnotateSheet from './AnnotateSheet.svelte'
  import ReadingSheet from './ReadingSheet.svelte'

  const close = () => nav.close()
</script>

{#if nav.sheet}
  {@const s = nav.sheet}
  {#key s}
    {#if s.kind === 'import'}<ImportSheet file={s.file} onclose={close} />
    {:else if s.kind === 'navigator'}<Navigator onclose={close} />
    {:else if s.kind === 'study'}<StudySheet request={s} onclose={close} />
    {:else if s.kind === 'compare'}<CompareSheet request={s} onclose={close} />
    {:else if s.kind === 'annotate'}<AnnotateSheet request={s} onclose={close} />
    {:else if s.kind === 'reading'}<ReadingSheet onclose={close} />
    {/if}
  {/key}
{/if}
