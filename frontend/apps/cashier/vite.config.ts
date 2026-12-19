import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Dev proxy: same-origin `/api` + `/broadcasting` calls are forwarded to the
// local-server running on :8080 so the app can run with empty base URLs.
export default defineConfig({
  base: '/cashier/',
  plugins: [react()],
  server: {
    port: 5175,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:8080', changeOrigin: true },
      '/broadcasting': { target: 'http://localhost:8080', changeOrigin: true },
    },
  },
  preview: { port: 5175, strictPort: true },
});
