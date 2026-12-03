import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Served from https://<user>.github.io/spotify-twin-finder/
export default defineConfig({
  base: './',
  plugins: [react()],
})
