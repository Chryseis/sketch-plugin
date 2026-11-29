import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,mjs}'],
    environment: 'node',
    testTimeout: 10000,
  },
  resolve: {
    alias: {
      '@skpm/timers': new URL('./tests/timer-shim.ts', import.meta.url)
        .pathname,
    },
  },
})
