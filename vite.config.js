import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Su GitHub Pages il sito vive in /<nome-repo>/ : usiamo percorsi relativi
// così funziona sia lì sia in locale senza configurazioni.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        gestureTest: resolve(import.meta.dirname, 'gesture-test.html'),
      },
    },
  },
  // il riconoscimento della mano gira in un worker di tipo "module"
  worker: { format: 'es' },
  server: { host: true },
});
