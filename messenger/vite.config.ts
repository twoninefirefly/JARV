import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the Matrix server is proxied onto the same origin, exactly as
// the reverse proxy does in production. The client never needs a server URL.
const homeserver = process.env.KIMBO_HOMESERVER ?? 'http://localhost:8008';

// Besides the chat interface, only the one address for making invitation codes.
const proxy = { '/_matrix': homeserver, '/_synapse/admin/v1/registration_tokens/new': homeserver };

export default defineConfig({
  plugins: [react()],
  optimizeDeps: { exclude: ['@matrix-org/matrix-sdk-crypto-wasm'] },
  build: {
    target: 'es2022',
    // Split once, cache long: the Matrix library barely changes between
    // releases of the app, so a returning device downloads only the small app
    // chunk instead of everything again.
    rollupOptions: {
      output: {
        advancedChunks: {
          groups: [
            { name: 'matrix', test: /node_modules[\\/]matrix-js-sdk[\\/]/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
  server: { port: 5199, proxy },
  preview: { port: 5199, proxy },
});
