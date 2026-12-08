/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

// BASE_PATH is set by the GitHub Pages workflow (e.g. "/post-studio/").
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      manifest: {
        name: 'PostStudio',
        short_name: 'PostStudio',
        description: 'Local-first editor for social media visuals',
        theme_color: '#15171c',
        background_color: '#15171c',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,json,wasm}'],
        // The experimental local LLM runtime (web-llm, about 6 MB per chunk) is left out of the precache:
        // it is fetched only when the user turns that feature on, which needs the network for its model anyway.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        manifestTransforms: [
          async (entries) => ({ manifest: entries.filter((e) => e.size <= 3 * 1024 * 1024), warnings: [] }),
        ],
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // Lazy ML models and wasm fetched from CDNs on first use (Phase 2+).
            urlPattern: ({ url }) => /\.(onnx|tflite|task|bin|wasm|traineddata(\.gz)?)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'models', expiration: { maxEntries: 40 } },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: true },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
