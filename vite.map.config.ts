import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// npm run build -- --config vite.map.config.ts
// Отдельная сборка редактора карт: build/map/map.html + meridian.map.json рядом.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: {
    outDir: 'build/map',
    emptyOutDir: false,
    rollupOptions: { input: 'map.html' },
  },
});
