import { defineConfig } from 'vite';

export default defineConfig({
  base: '/static/pano-overlays/',
  worker: { format: 'es' },
  build: {
    outDir: '../pano_namer/static/pano-overlays',
    emptyOutDir: true,
    rollupOptions: {
      input: 'src/embed.ts',
      preserveEntrySignatures: 'exports-only',
      output: {
        entryFileNames: 'pano-overlay.js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: asset => asset.names.some(name => name.endsWith('.css'))
          ? 'pano-overlay.css' : 'assets/[name]-[hash][extname]',
      },
    },
  },
});
