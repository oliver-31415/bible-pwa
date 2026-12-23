import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'
import { trackKeyboard } from './lib/keyboard'
import { mark } from './lib/launch'

mark('main')
trackKeyboard()
if (!import.meta.env.DEV) import('./lib/updates').then((m) => m.startUpdates())

const app = mount(App, {
  target: document.getElementById('app')!,
})

export default app

// Test hooks for the WebKit test driver.
if (import.meta.env.DEV) {
  import('./lib/nav.svelte').then(({ nav }) => {
    const w = window as unknown as {
      __import: (f: File | File[]) => void
      __atlas: (opts?: { book?: number; chapter?: number; place?: string }) => void
      __push: (screen: Parameters<typeof nav.push>[0]) => void
    }
    w.__import = (f) => nav.open({ kind: 'import', files: Array.isArray(f) ? f : [f] })
    w.__push = (screen) => nav.push(screen)
    w.__atlas = (opts = {}) => nav.push({ kind: 'atlas', ...opts })
  })
}
