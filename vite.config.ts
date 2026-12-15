import { defineConfig, type Plugin } from 'vite';
import { attachCoopRelayToHttpServer } from './server/coop-relay.mjs';

function backroomsCoopRelayPlugin(): Plugin {
  return {
    name: 'backrooms-coop-relay',
    configureServer(server) {
      if (server.httpServer) {
        attachCoopRelayToHttpServer(server.httpServer, '/coop-ws');
      }
    },
    configurePreviewServer(server) {
      if (server.httpServer) {
        attachCoopRelayToHttpServer(server.httpServer, '/coop-ws');
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [backroomsCoopRelayPlugin()],
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('/node_modules/three/') || id.includes('\\node_modules\\three\\')) {
            return 'three';
          }
          return undefined;
        },
      },
    },
  },
});
