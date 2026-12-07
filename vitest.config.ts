import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Vite n'accepte pas les séparateurs Windows (`\`) dans un remplacement d'alias.
const dir = (rel: string) => fileURLToPath(new URL(rel, import.meta.url)).replaceAll('\\', '/')

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node'
  },
  resolve: {
    alias: {
      '~~': dir('./'),
      '~/': dir('./app/')
    }
  }
})
