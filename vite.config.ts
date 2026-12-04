import { configDefaults, defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler|lucide-react)[\\/]/,
            },
            {
              name: 'card-pool',
              test: /[\\/]src[\\/](cards[\\/]|game[\\/](generated-card-pool|card-pool-codec|card-pool|starter-deck)\.)/,
            },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      '/ws': {
        target: 'ws://localhost:8787',
        ws: true,
      },
    },
  },
  test: {
    css: true,
    exclude: [
      ...configDefaults.exclude,
      '**/output/**',
      '**/.tmp-*/**',
      '**/.codex-remote-attachments/**',
    ],
  },
})
