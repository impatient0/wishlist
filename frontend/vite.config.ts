import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
      '/uploads': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
      '/mcp': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    // Allow Vitest to load raw stylesheet sources instead of stubbing ?raw CSS imports to "".
    css: {
      include: [/\/src\/fonts\.css\?raw$/, /\/src\/styles\/app\.css\?raw$/],
    },
  },
});
