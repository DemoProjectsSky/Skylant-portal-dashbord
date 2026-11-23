import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // Stable third-party code lives in its own long-cached files; page code changes without invalidating them.
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'react'
          if (/node_modules\/(@tanstack|socket\.io-client|engine\.io-client|socket\.io-parser)\//.test(id)) return 'data'
          return undefined
        },
      },
    },
  },
})
