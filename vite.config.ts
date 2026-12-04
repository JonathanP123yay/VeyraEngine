import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['veyra-logo.png'],
      manifest: {
        name: 'Veyra Engine',
        short_name: 'Veyra',
        description: 'Browser-based 2D and 3D game development engine',
        theme_color: '#11131a',
        background_color: '#11131a',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          { src: './veyra-logo.png', sizes: '151x154', type: 'image/png', purpose: 'any' }
        ]
      },
      workbox: {
        navigateFallback: './index.html',
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globIgnores: ['**/local-ai-worker-*.js', '**/lib-*.js', '**/typescript-*.js'],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/typescript-.*\.js$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'veyra-typescript-compiler',
              expiration: { maxEntries: 1, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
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
