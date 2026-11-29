import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The browser only talks to Vite (localhost:5173). Vite forwards /api/* to
// the FastAPI server, so there's no CORS setup and no AWS key in the browser
// (ADR-002).
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
})
