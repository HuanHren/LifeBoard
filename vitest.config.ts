import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: [
      'tests/persistence/**/*.test.ts',
      'tests/calendar/**/*.test.ts',
      'tests/weather-effects/**/*.test.ts',
      'tests/weather-react/**/*.test.ts',
    ],
  },
})
