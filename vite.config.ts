import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// The release workflow reads it back from the live site: the only proof of which version players get.
const commit = process.env.VERCEL_GIT_COMMIT_SHA
const commitTag: Plugin = {
  name: 'commit-tag',
  transformIndexHtml: () =>
    commit ? [{ tag: 'meta', attrs: { name: 'commit', content: commit }, injectTo: 'head' }] : [],
}

export default defineConfig({
  plugins: [react(), commitTag],
  test: {
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'app',
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts'],
          include: ['src/**/*.test.{ts,tsx}'],
        },
      },
      {
        extends: true,
        test: {
          name: 'server',
          environment: 'node',
          include: ['server/**/*.test.ts', 'scripts/**/*.test.ts'],
        },
      },
    ],
  },
})
