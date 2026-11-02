import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// One code base, several sites (see src/main.tsx)
const site = process.env.VITE_SITE || 'okaasan'
const base = process.env.VITE_BASE_PATH || '/'
const vlogTitle = process.env.VITE_SITE_TITLE || 'Vlog'
const vlogColor = '#2a78d6'

/** index.html is okaasan's: give the vlog its own name and icons */
function vlogHtml(): Plugin {
  return {
    name: 'vlog-html',
    transformIndexHtml(html) {
      return html
        .replace(/<title>.*<\/title>/, `<title>${vlogTitle}</title>`)
        .replace(/content="Okaasan[^"]*"/, `content="${vlogTitle}"`)
        .replace(/<meta name="theme-color" content="[^"]*" \/>/, `<meta name="theme-color" content="${vlogColor}" />`)
        .replace(/<link rel="apple-touch-icon" href="[^"]*" \/>/, `<link rel="apple-touch-icon" href="${base}vlog/apple-touch-icon.png" />`)
        // vite-plugin-pwa adds the vlog manifest
        .replace(/\s*<link rel="manifest" href="\/manifest.json" \/>/, '')
    },
  }
}

/** Other sites still parse the vlog code (main.tsx picks the app at
 * runtime), so give them a do-nothing service worker registration */
function noPWA(): Plugin {
  const id = 'virtual:pwa-register'
  return {
    name: 'no-pwa',
    resolveId: (source) => (source === id ? '\0' + id : null),
    load: (resolved) => (resolved === '\0' + id ? 'export function registerSW() { return () => {} }' : null),
  }
}

/** Installable, offline-capable vlog. Only index.html and the icons are
 * downloaded at install; code, data and photos are kept as they are used,
 * and src/vlog/offline.ts fetches the cookbook ahead of time. */
const vlogPWA = () => VitePWA({
  registerType: 'autoUpdate',
  injectRegister: false,
  manifest: {
    name: vlogTitle,
    short_name: vlogTitle,
    description: vlogTitle,
    start_url: base,
    scope: base,
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: vlogColor,
    icons: [
      { src: 'vlog/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'vlog/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'vlog/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    globPatterns: ['index.html', 'vlog/*.png'],
    navigateFallbackDenylist: [/\/api\//, /\/uploads\//],
    clientsClaim: true,
    skipWaiting: true,
    cleanupOutdatedCaches: true,
    runtimeCaching: [
      {
        // The feed: show new posts when online, the last copy when not
        urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.endsWith('/api/vlog/activities.json'),
        handler: 'NetworkFirst',
        options: { cacheName: 'vlog-feed', networkTimeoutSeconds: 4 },
      },
      {
        urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/api/') && url.pathname.endsWith('.json'),
        handler: 'StaleWhileRevalidate',
        options: { cacheName: 'vlog-data' },
      },
      {
        urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/uploads/'),
        handler: 'CacheFirst',
        options: { cacheName: 'vlog-media', expiration: { maxEntries: 500, purgeOnQuotaError: true } },
      },
      {
        // Hashed file names: a new build means new URLs
        urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/assets/'),
        handler: 'CacheFirst',
        options: { cacheName: 'vlog-code', expiration: { maxEntries: 400, purgeOnQuotaError: true } },
      },
      {
        urlPattern: ({ url }) => url.hostname === 'i.ytimg.com',
        handler: 'CacheFirst',
        options: {
          cacheName: 'vlog-thumbnails',
          cacheableResponse: { statuses: [0, 200] },
          expiration: { maxEntries: 200, maxAgeSeconds: 90 * 24 * 3600, purgeOnQuotaError: true },
        },
      },
    ],
  },
})

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), ...(site === 'vlog' ? [vlogHtml(), vlogPWA()] : [noPWA()])],
  // Set base path for GitHub Pages deployment
  base: process.env.VITE_BASE_PATH || '/',
  server: {
    port: 3000,
    host: true,
    open: true,
    allowedHosts: [
      "recipes.local",
      "recipes.nas",
    ],
    proxy: {
      '/api/ws': {
        target: 'ws://localhost:5001',
        ws: true,
        rewrite: (path) => path.replace(/^\/api/, '')
      },
      '/api': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, '')
      }
    },
    watch: {
      ignored: ['**/uploads/**', '**/database.db'],
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    // Ensure assets are properly handled
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        // Ensure consistent asset naming
        assetFileNames: 'assets/[name]-[hash][extname]',
        chunkFileNames: 'assets/[name]-[hash].js',
        entryFileNames: 'assets/[name]-[hash].js'
      }
    }
  },
  resolve: {
    alias: {
      '@': '/src'
    }
  }
}) 