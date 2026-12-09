// A new version installs in the background but only takes over when the app is next hidden, and never while a note
// is being written or a Bible imported: iOS keeps home-screen apps alive for days, so without this an old page
// would run on against a new cache. Resuming the app checks for a new version (at most hourly).

import { registerSW } from 'virtual:pwa-register'
import { importer } from './importer.svelte'

export function startUpdates() {
  let waiting = false
  let lastCheck = Date.now()
  let registration: ServiceWorkerRegistration | undefined

  const update = registerSW({
    onNeedRefresh: () => (waiting = true),
    onRegisteredSW: (_, r) => (registration = r),
  })

  // Busy: importing, typing, or holding unsaved text in a note editor that has lost focus.
  const busy = () =>
    importer.state.stage === 'running' ||
    !!document.activeElement?.matches('textarea, input:not(#keyboard-primer)') ||
    !!document.querySelector('[data-dirty]')

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (waiting && !busy()) update(true)
    } else if (Date.now() - lastCheck > 3600_000) {
      lastCheck = Date.now()
      registration?.update().catch(() => {})
    }
  })
}
