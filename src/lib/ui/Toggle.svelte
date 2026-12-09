<script lang="ts">
  // UISwitch, in the owner's accent rather than system green, so it sits with the rest of the tinted controls.
  let { checked, onchange, label }: { checked: boolean; onchange: (v: boolean) => void; label?: string } = $props()
</script>

<button class="switch" class:on={checked} role="switch" aria-checked={checked} aria-label={label} onclick={() => onchange(!checked)}>
  <span class="knob"></span>
</button>

<style>
  .switch {
    position: relative;
    flex: none;
    width: 51px;
    height: 31px;
    border-radius: 16px;
    background: var(--fill);
    transition: background 0.25s var(--ease-ios);
  }
  .switch.on { background: var(--tint); }
  .knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 27px;
    height: 27px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 3px 8px rgba(0, 0, 0, 0.15), 0 1px 1px rgba(0, 0, 0, 0.16);
    transition: transform 0.25s var(--ease-ios);
  }
  .on .knob { transform: translateX(20px); }
</style>
