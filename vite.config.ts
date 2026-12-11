import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id: string): string | undefined {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/src/audio/')) return 'audio';
          if (normalized.includes('/src/sim/')) return 'sim';
          if (normalized.includes('/src/render/')) return 'render';
          return undefined;
        },
      },
    },
  },
});
