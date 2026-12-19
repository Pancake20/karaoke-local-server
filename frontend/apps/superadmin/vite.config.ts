import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Dev proxy: same-origin `/api` calls are forwarded to the cloud API on :8081.
export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: {
    port: 5176,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:8081', changeOrigin: true },
    },
  },
  preview: { port: 5176, strictPort: true },
});
