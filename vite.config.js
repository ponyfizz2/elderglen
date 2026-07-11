import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works on GitHub Pages under /elderglen/
  base: './',
  // Keep the app and the three/examples addons on one copy of three.
  resolve: {
    dedupe: ['three'],
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1200,
  },
});
