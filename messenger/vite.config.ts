import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the Matrix server is proxied onto the same origin, exactly as
// the reverse proxy does in production. The client never needs a server URL.
const homeserver = process.env.KIMBO_HOMESERVER ?? 'http://localhost:8008';

export default defineConfig({
  plugins: [react()],
  optimizeDeps: { exclude: ['@matrix-org/matrix-sdk-crypto-wasm'] },
  build: { target: 'es2022' },
  server: { port: 5199, proxy: { '/_matrix': homeserver } },
  preview: { port: 5199, proxy: { '/_matrix': homeserver } },
});
