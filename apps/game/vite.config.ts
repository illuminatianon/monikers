import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import { mockApiPlugin } from './scripts/mock-api-plugin';

const useMockApi = process.env.MOCK_API === '1';

export default defineConfig({
  plugins: [vue(), tailwindcss(), ...(useMockApi ? [mockApiPlugin()] : [])],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: useMockApi
      ? undefined
      : {
          '/api': {
            target: 'http://127.0.0.1:8787',
            changeOrigin: true,
          },
        },
  },
});
