import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' — sayt istənilən statik hostda (GitHub Pages alt qovluğu daxil) işləsin
export default defineConfig({
  base: './',
  plugins: [react()],
})
