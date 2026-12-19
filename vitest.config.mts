import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Several PGlite instances start at once on a cold run; that can take more than the default 10s.
    hookTimeout: 30_000,
  },
})
