import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

// GitHub Pages serves the app under the repository name.
const base = '/rent-ledger/'

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      // SQLite is a .wasm file: without it the app would not start offline.
      workbox: { globPatterns: ['**/*.{js,css,html,wasm}'] },
      manifest: {
        name: 'Affitti',
        short_name: 'Affitti',
        description: 'Gestione degli affitti',
        lang: 'it',
        display: 'standalone',
        background_color: '#f6f7f5',
        theme_color: '#1f5c4a',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: { include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.ts'] },
})
