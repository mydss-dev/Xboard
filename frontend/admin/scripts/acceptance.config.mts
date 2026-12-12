import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  test: {
    include: ['scripts/acceptance/*.integration.ts'],
    testTimeout: 120000,
    hookTimeout: 30000,
    fileParallelism: false,
    maxWorkers: 1,
  },
})
