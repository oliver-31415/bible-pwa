<script lang="ts">
  // Shows whichever sheet is open. Each sheet animates itself out, then calls nav.close().
  import { nav } from '../nav.svelte'
  import ImportSheet from './ImportSheet.svelte'
  import Navigator from './Navigator.svelte'
  import StudySheet from './StudySheet.svelte'
  import CompareSheet from './CompareSheet.svelte'
  import AnnotateSheet from './AnnotateSheet.svelte'
  import ReadingSheet from './ReadingSheet.svelte'
  import OriginalSheet from './OriginalSheet.svelte'
  import BooksSheet from './BooksSheet.svelte'

  // Only the sheet that asked: a sheet opened while the last one was still closing must stay open.
  const closer = (s: unknown) => () => {
    if (nav.sheet === s) nav.close()
  }
</script>

{#if nav.sheet}
  {@const s = nav.sheet}
  {@const close = closer(s)}
  {#key s}
    {#if s.kind === 'import'}<ImportSheet files={s.files} onclose={close} />
    {:else if s.kind === 'navigator'}<Navigator onclose={close} />
    {:else if s.kind === 'study'}<StudySheet request={s} onclose={close} />
    {:else if s.kind === 'compare'}<CompareSheet request={s} onclose={close} />
    {:else if s.kind === 'annotate'}<AnnotateSheet request={s} onclose={close} />
    {:else if s.kind === 'reading'}<ReadingSheet onclose={close} />
    {:else if s.kind === 'original'}<OriginalSheet request={s} onclose={close} />
    {:else if s.kind === 'books'}<BooksSheet request={s} onclose={close} />
    {/if}
  {/key}
{/if}
