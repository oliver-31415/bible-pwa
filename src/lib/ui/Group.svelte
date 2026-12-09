<script lang="ts">
  // An inset grouped table section: optional uppercase header, rounded rows separated by inset hairlines, an
  // optional footer. Rows are Row components (or anything with the .cell class).
  import type { Snippet } from 'svelte'
  let { header, footer, children }: { header?: string; footer?: string; children: Snippet } = $props()
</script>

<section>
  {#if header}<h2>{header}</h2>{/if}
  <div class="group">{@render children()}</div>
  {#if footer}<p>{footer}</p>{/if}
</section>

<style>
  section { margin: 0 16px 28px; }
  h2 {
    font: var(--t-footnote);
    text-transform: uppercase;
    color: var(--label-2);
    margin: 0 16px 6px;
    letter-spacing: 0.02em;
  }
  .group {
    background: var(--cell);
    border-radius: var(--r-group);
    overflow: hidden;
  }
  .group > :global(.cell .cell)::before { display: none; }
  .group > :global(.cell + .cell)::before, .group > :global(.cell + input + .cell)::before {
    content: '';
    position: absolute;
    z-index: 1;
    top: 0;
    left: var(--inset, 16px);
    right: 0;
    height: 0.5px;
    background: var(--separator);
  }
  p { font: var(--t-footnote); color: var(--label-2); margin: 6px 16px 0; }
</style>
