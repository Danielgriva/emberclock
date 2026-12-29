import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/agents': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/')) {
            return 'agents-client';
          }
          if (id.includes('/src/data/')) {
            return 'game-data';
          }
          if (id.includes('/src/audio/') || id.includes('/src/vfx/')) {
            return 'audio-vfx';
          }
          if (id.includes('/src/ui/')) {
            return 'game-ui';
          }
          if (id.includes('/src/render/')) {
            return 'renderer';
          }
          return undefined;
        },
      },
    },
  },
});
