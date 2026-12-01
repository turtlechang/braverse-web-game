import { configDefaults, defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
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
