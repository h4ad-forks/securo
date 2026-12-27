import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { defineConfig } from 'vite'

// Storybook's own Vite config: the app config carries the PWA service worker,
// which would cache and intercept the stories and their mocked requests.
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify('0.0.0-storybook'),
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '../src'),
    },
  },
})
