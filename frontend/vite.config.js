import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During development the Python API runs on port 8000 and Vite forwards /api to it.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8000' } },
});
