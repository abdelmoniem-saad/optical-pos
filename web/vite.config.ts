import { backendPlugin, dataMode } from './backendPlugin.ts'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd())
  const register = dataMode(env) === 'register'
  const staging = env.VITE_LENSY_STAGING === 'true'
  const brand = register && !staging ? env.VITE_APP_BRAND : undefined
  const name = register ? (brand || 'LensyPOS') + ' Register' : 'LensyPOS'
  const shortName = register ? (brand || 'Lensy Register') : 'LensyPOS'
  if (mode === 'register' && !register) throw new Error('Register build requires VITE_DATA_MODE=register')
  return {
    build: { outDir: register ? 'dist-register' : 'dist' },
    plugins: [
      !!brand && {
        name: 'register-title',
        transformIndexHtml: html => html.replace('<title>LensyPOS</title>', () =>
          '<title>' + name.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '</title>'),
      },
      backendPlugin(),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: register ? 'prompt' : 'autoUpdate',
        injectRegister: 'auto',
        includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: staging ? name + ' TEST' : name,
          short_name: staging ? shortName + ' TEST' : shortName,
          description: 'Optical retail point of sale',
          theme_color: '#1976d2',
          background_color: '#f5f5f7',
          display: 'standalone',
          start_url: '/',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // Precache the app shell + assets only; Supabase API calls fall through
          // to the network (cached reads come from the TanStack Query persister).
          navigateFallback: '/index.html',
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        },
        devOptions: { enabled: false },
      }),
    ],
    server: {
      // Honor a port assigned by the launch/preview tooling (PORT env), else 5173.
      port: process.env.PORT ? Number(process.env.PORT) : register ? 5175 : 5173,
      host: register ? '127.0.0.1' : true,
      strictPort: register,
    },
  }
})
