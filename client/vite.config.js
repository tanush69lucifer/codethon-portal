import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev: Vite on :5173 proxies /api to the API (default :5000).
// Running another app on 5000? Start the API with PORT=5001 and Vite with API_PORT=5001.
// Prod: `npm run build` -> client/dist, served by the API itself (same origin).
const API = `http://localhost:${process.env.API_PORT || 5000}`;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': API, '/health': API },
  },
  build: {
    chunkSizeWarningLimit: 3000,
    rollupOptions: {
      output: { manualChunks: { monaco: ['monaco-editor/esm/vs/editor/edcore.main'] } },
    },
  },
});
