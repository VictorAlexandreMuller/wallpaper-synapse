import { defineConfig } from 'vite';

// Dev: Vite serves index.html + ES modules.
// Build: library mode emits ONE classic IIFE script (assets/synapse.js) so the wallpaper
// loads from file:// inside Wallpaper Engine's CEF without ES-module CORS restrictions.
// scripts/package-wallpaper.mjs then writes dist/index.html + project.json around it.
export default defineConfig({
  base: './',
  server: { port: 5173, strictPort: false },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    target: 'es2022',
    outDir: 'dist/assets',
    emptyOutDir: true,
    copyPublicDir: false,
    minify: true,
    sourcemap: false,
    reportCompressedSize: false,
    lib: {
      entry: 'src/main.ts',
      formats: ['iife'],
      name: 'Synapse',
      fileName: () => 'synapse.js',
    },
  },
});
