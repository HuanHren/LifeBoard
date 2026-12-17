import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

// App-local weather tests supplement, never replace, the host weather suites.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) } },
  test: {
    environment: 'node',
    include: ['apps/web-weather/app/weather/**/*.test.ts'],
  },
})
