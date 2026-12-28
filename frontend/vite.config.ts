import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const processEnv = (
  globalThis as { process?: { env?: Record<string, string | undefined> } }
).process?.env;

export default defineConfig({
  base: processEnv?.VITE_BASE_PATH || './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        ws: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
});
