import { defineConfig } from 'vite';

export default defineConfig({
  base: '/build/',
  // Sans cela, Vite copierait public/ (dont index.php) dans public/build/.
  publicDir: false,
  build: {
    outDir: 'public/build',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: 'assets/main.tsx',
      output: {
        entryFileNames: 'app.js',
        chunkFileNames: '[name].js',
        assetFileNames: 'app[extname]',
      },
    },
  },
});
