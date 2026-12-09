<script lang="ts" generics="T">
  // UISegmentedControl: a grey track with a raised white (dark: grey) thumb that slides to the chosen segment.
  let { options, value, label, name, onchange }: {
    options: T[]
    value: T
    label: (o: T) => string
    /** A spoken name, when the label is shortened ("OT"). */
    name?: (o: T) => string
    onchange: (o: T) => void
  } = $props()

  const index = $derived(Math.max(0, options.indexOf(value)))
</script>

<div class="track" role="radiogroup" style:--n={options.length} style:--i={index}>
  <div class="thumb" aria-hidden="true"></div>
  {#each options as o, i}
    <button
      role="radio"
      aria-checked={i === index}
      aria-label={name?.(o)}
      class:on={i === index}
      onclick={() => onchange(o)}
    >{label(o)}</button>
  {/each}
</div>

<style>
  .track {
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--n), 1fr);
    background: var(--fill-3);
    border-radius: var(--r-control);
    padding: 2px;
    min-height: 32px;
  }
  .thumb {
    position: absolute;
    top: 2px;
    bottom: 2px;
    left: 2px;
    width: calc((100% - 4px) / var(--n));
    transform: translateX(calc(100% * var(--i)));
    border-radius: 7px;
    background: var(--cell);
    box-shadow: 0 3px 8px rgba(0, 0, 0, 0.12), 0 3px 1px rgba(0, 0, 0, 0.04);
    transition: transform 0.3s var(--ease-ios);
  }
  :global([data-theme='dark']) .thumb { background: #636366; }
  :global([data-theme='dark'][data-paper]) .thumb { background: #4a4234; }
  button {
    position: relative;
    font: 500 13px/18px var(--font-ui);
    padding: 6px 8px;
    color: var(--label);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  button.on { font-weight: 600; }
</style>
