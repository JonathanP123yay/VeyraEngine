import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Veyra Engine',
        short_name: 'Veyra',
        description: 'Browser-based 2D and 3D game development engine',
        theme_color: '#11131a',
        background_color: '#11131a',
        display: 'standalone',
        icons: [
          { src: './favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }
        ]
      },
      workbox: {
        navigateFallback: '/index.html',
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globIgnores: ['**/local-ai-worker-*.js', '**/lib-*.js'],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/(?:local-ai-worker|lib)-.*\.js$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'veyra-ai-runtime',
              expiration: { maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      }
    })
  ],
  build: {
    target: 'es2022'
  }
})
