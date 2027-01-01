import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { alphaTab } from '@coderline/alphatab-vite';
import { VitePWA } from 'vite-plugin-pwa';

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf-8')
) as { version: string };

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    alphaTab(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/*.png'],
      manifest: {
        name: 'Workout Tabs',
        short_name: 'Workout Tabs',
        lang: 'pt-BR',
        description:
          'Tocador de tablaturas com visualização do braço e workouts.',
        theme_color: '#0f1117',
        background_color: '#0f1117',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        launch_handler: {
          client_mode: ['focus-existing', 'auto'],
        },
        icons: [
          {
            src: './icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: './icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: './icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        file_handlers: [
          {
            action: './',
            accept: {
              'application/octet-stream': ['.gp', '.gp3', '.gp4', '.gp5', '.gpx', '.gtp', '.cap'],
              'application/xml': ['.xml', '.musicxml'],
              'application/vnd.recordare.musicxml': ['.mxl'],
              'text/plain': ['.tex'],
            },
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,woff,sf2,wasm}'],
        globIgnores: [
          '**/soundfont/default.sf3',
          '**/soundfont/sonivox.sf3',
          '**/font/Bravura.svg',
          '**/*.txt',
          '**/*.md',
        ],
        runtimeCaching: [
          {
            urlPattern: /\.(?:sf2|sf3|woff2?|eot|otf|ttf)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'alphatab-assets-cache',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 2500,
  },
});
