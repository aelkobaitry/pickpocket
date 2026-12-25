import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Test and development only. The live site is built from vite.config.ts, which never reaches src/preview/.
export default defineConfig({
  root: 'src/preview',
  base: '/previews/',
  publicDir: '../../public',
  plugins: [react()],
  build: { outDir: '../../dist-previews', emptyOutDir: true },
})
