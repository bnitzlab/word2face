import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  cacheDir: '.vite',
  build: { rollupOptions: { input: ['index.html', 'about.html'] } },
});
