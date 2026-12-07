import path from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: { proxy: { '/api': 'http://localhost:8000' } },
  build: {
    rollupOptions: {
      output: { manualChunks: { recharts: ['recharts'], vendor: ['react', 'react-dom', 'react-router-dom'] } },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
