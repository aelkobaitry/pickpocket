import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Scratch: draws the motion ideas for the owner to pick from. Never merged.
export default defineConfig({
  root: 'src/ideas',
  base: './',
  publicDir: '../../public',
  plugins: [react()],
  build: { outDir: '../../dist-ideas', emptyOutDir: true },
})
