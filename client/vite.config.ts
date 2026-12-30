import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@pims/shared': path.resolve(import.meta.dirname, '../shared/src/index.ts') } },
  server: { port: 5180, strictPort: true, proxy: { '/api': 'http://127.0.0.1:4000' } },
  build: { chunkSizeWarningLimit: 1200 },
});
