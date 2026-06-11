import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,
    watch: {
      // Use polling for Docker volume mounts (Windows → Linux container)
      usePolling: true,
      interval: 1000,
    },
  },
});
