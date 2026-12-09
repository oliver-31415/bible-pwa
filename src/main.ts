import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'

const app = mount(App, {
  target: document.getElementById('app')!,
})

export default app

// Test hook for the WebKit test driver: open the import sheet for a file without going through Settings.
if (import.meta.env.DEV) {
  import('./lib/nav.svelte').then(({ nav }) => {
    ;(window as unknown as { __import: (f: File) => void }).__import = (file) => nav.open({ kind: 'import', file })
  })
}
