import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

function cloudApiProxy() {
  return {
    '/api': { target: 'http://localhost:8081', changeOrigin: true },
  };
}

// Halaman promosi publik. Paket dibaca dari endpoint Cloud publik lewat same-origin `/api`.
export default defineConfig({
  base: '/',
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: cloudApiProxy() },
  preview: { port: 5173, strictPort: true, proxy: cloudApiProxy() },
});
