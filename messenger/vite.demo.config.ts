// Builds the click-through preview: the real screens with sample data instead of a server.
//   npx vite build -c vite.demo.config.ts && node scripts/demo-page.mjs
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const demo = (name: string): string => fileURLToPath(new URL(`./src/demo/${name}.ts`, import.meta.url));

export default defineConfig({
  plugins: [react()],
  mode: 'demo',
  base: './',
  resolve: {
    alias: [
      { find: /^\.\.?\/(mx|media|vault|skin|backdropPics|decoy)$/, replacement: fileURLToPath(new URL('./src/demo/', import.meta.url)) + '$1.ts' },
      { find: 'matrix-js-sdk', replacement: demo('sdk') },
    ],
  },
  publicDir: false,
  build: { outDir: 'dist-demo', assetsInlineLimit: 2_000_000, rolldownOptions: { output: { codeSplitting: false } } },
});
