import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite configuration with @/ alias pointing to src/ (decoded for paths with spaces)
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': decodeURIComponent(new URL('./src', import.meta.url).pathname),
    },
  },
});
