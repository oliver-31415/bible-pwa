import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { VitePWA } from 'vite-plugin-pwa'

// base './' so the build works under a GitHub Pages project path as well as at a root.
export default defineConfig({
  base: './',
  plugins: [
    svelte(),
    // Installable and offline: the app shell, fonts and the SQLite WebAssembly are precached, so after the first visit
    // it opens without a connection. The owner's Bibles and notes live in the browser's own storage, not the cache.
    VitePWA({
      // The app applies updates itself (src/lib/updates.ts): quietly, in the background, never mid-note.
      registerType: 'prompt',
      injectRegister: null,
      manifest: {
        name: 'Bible',
        short_name: 'Bible',
        description: 'Read and study the Bibles you own.',
        display: 'standalone',
        orientation: 'any',
        start_url: '.',
        scope: '.',
        background_color: '#000000',
        theme_color: '#000000',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,wasm,ttf,png,svg,txt,json,webp}'],
        globIgnores: ['**/original/**', '**/lab/**'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        // The lab/ test pages open as themselves, not as the app.
        navigateFallbackDenylist: [/\/lab\//],
      },
    }),
  ],
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 5199 },
})
