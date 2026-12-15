<script lang="ts">
  // The app-wide alert (UIAlertController's centred card with stacked or side-by-side buttons) and toast (a small
  // capsule above the bottom edge with an optional action, used where Android showed a snackbar).
  import { nav } from '../nav.svelte'

  let toastTimer: ReturnType<typeof setTimeout> | undefined
  $effect(() => {
    const t = nav.toast
    if (!t) return
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      if (nav.toast?.id === t.id) nav.toast = null
    }, t.action ? 5000 : 2600)
  })

  // VoiceOver and a keyboard start on the alert's safe choice, as UIAlertController's preferred action.
  let alertEl = $state<HTMLDivElement>()
  $effect(() => {
    if (nav.alert && alertEl) (alertEl.querySelector<HTMLButtonElement>('.cancel') ?? alertEl.querySelector('button'))?.focus()
  })

  function act(run?: () => void) {
    nav.alert = null
    run?.()
  }
</script>

{#if nav.alert}
  {@const a = nav.alert}
  <div class="dim" aria-hidden="true"></div>
  <div class="alert" bind:this={alertEl} role="alertdialog" aria-modal="true" aria-label={a.title}>
    <div class="msg">
      <h2>{a.title}</h2>
      {#if a.message}<p>{a.message}</p>{/if}
    </div>
    <div class="buttons" class:stacked={a.actions.length > 2}>
      {#each a.actions as action}
        <button
          class:cancel={action.role === 'cancel'}
          class:destructive={action.role === 'destructive'}
          onclick={() => act(action.run)}
        >{action.label}</button>
      {/each}
    </div>
  </div>
{/if}

{#if nav.toast}
  {#key nav.toast.id}
    <div class="toast" role="status">
      <span>{nav.toast.text}</span>
      {#if nav.toast.action}
        {@const action = nav.toast.action}
        <!-- The action is read before the toast is cleared: `action` follows nav.toast, which is null after. -->
        <button onclick={() => { const run = action.run; nav.toast = null; run() }}>{action.label}</button>
      {/if}
    </div>
  {/key}
{/if}

<style>
  .dim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.36); z-index: 80; animation: fade 0.2s; }
  .alert {
    position: fixed;
    z-index: 81;
    top: 50%;
    left: 50%;
    width: 270px;
    transform: translate(-50%, -50%);
    border-radius: 14px;
    overflow: hidden;
    background: color-mix(in srgb, var(--bg-elevated) 94%, transparent);
    -webkit-backdrop-filter: blur(40px) saturate(180%);
    backdrop-filter: blur(40px) saturate(180%);
    text-align: center;
    animation: alert 0.3s var(--ease-ios);
  }
  @keyframes alert { from { transform: translate(-50%, -50%) scale(1.15); opacity: 0; } }
  @keyframes fade { from { opacity: 0; } }
  .msg { padding: 19px 16px 17px; }
  h2 { font: var(--t-headline); margin: 0; }
  p { font: var(--t-footnote); margin: 4px 0 0; white-space: pre-line; max-height: 50vh; overflow-y: auto; }
  .buttons { display: flex; box-shadow: 0 -0.5px 0 var(--separator); }
  .buttons.stacked { flex-direction: column-reverse; }
  .buttons button { flex: 1; min-height: 44px; font: var(--t-body); color: var(--tint); }
  .buttons:not(.stacked) button + button { box-shadow: -0.5px 0 0 var(--separator); }
  .buttons.stacked button + button { box-shadow: 0 0.5px 0 var(--separator); }
  .buttons button.cancel { font-weight: 600; }
  .buttons button.destructive { color: var(--red); }
  .buttons button:active { background: var(--fill-2); }
  .toast {
    position: fixed;
    z-index: 70;
    left: 50%;
    bottom: calc(var(--safe-bottom) + 80px);
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 14px;
    max-width: calc(100vw - 32px);
    padding: 12px 18px;
    border-radius: 22px;
    background: color-mix(in srgb, var(--bg-elevated) 94%, transparent);
    -webkit-backdrop-filter: blur(30px) saturate(180%);
    backdrop-filter: blur(30px) saturate(180%);
    box-shadow: 0 6px 30px rgba(0, 0, 0, 0.2), 0 0 0 0.5px var(--separator);
    font: var(--t-subhead);
    animation: rise 0.35s var(--ease-ios);
  }
  @keyframes rise { from { transform: translate(-50%, 20px); opacity: 0; } }
  .toast button { color: var(--tint); font-weight: 600; }
</style>
