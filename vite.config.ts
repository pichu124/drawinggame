import { viteSingleFile } from 'vite-plugin-singlefile'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // One HTML file with everything in it: easy to host, and works offline once open.
  plugins: [viteSingleFile()],
  test: { testTimeout: 60_000, include: ['tests/**/*.test.ts'] },
})
