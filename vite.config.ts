import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import experimentalSubtitles from './dev/watermark-studio/plugin.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => ({
  base: '/admin/',
  cacheDir: process.env.WATERMARK_VITE_CACHE_DIR,
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  plugins: [tailwindcss(), experimentalSubtitles(loadEnv(mode, __dirname, '').API_BASE_URL || 'http://127.0.0.1:8080')],
  server: {
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' },
    port: 5174,
    strictPort: true,
    proxy: {
      '/admin/api': {
        target: loadEnv(mode, __dirname, '').API_BASE_URL || 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
    },
  },
  preview: { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    testTimeout: 15000,
  },
}));
