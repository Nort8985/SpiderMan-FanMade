import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// npm run build -- --config vite.editor.config.ts
// Самостоятельная локальная сборка без игровых страниц и сервера.
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [viteSingleFile()],
  build: {
    outDir: 'build/editor',
    emptyOutDir: false,
    rollupOptions: { input: 'editor.html' },
  },
});
