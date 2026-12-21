import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const pkgOf = (id: string) => id.match(/node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/)?.[1]?.replace('\\', '/')

const REACT_CORE = new Set(['react', 'react-dom', 'scheduler', 'react-router', 'react-router-dom'])
const CHART_DEPS = new Set([
  'recharts',
  'victory-vendor',
  'decimal.js-light',
  'eventemitter3',
  'es-toolkit',
  'immer',
  'redux',
  'redux-thunk',
  'reselect',
  '@reduxjs/toolkit',
  'react-redux',
  'react-is',
  'use-sync-external-store',
  'tiny-invariant',
  'internmap',
])

// Backend for the dev server and `vite preview` (used by the e2e suite against a production build).
const API_PROXY_TARGET = process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8000'
const apiProxy = {
  '/api': {
    target: API_PROXY_TARGET,
    changeOrigin: true,
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: apiProxy,
  },
  preview: {
    port: 4173,
    proxy: apiProxy,
  },
  build: {
    rolldownOptions: {
      output: {
        // Rolldown groups: higher priority wins. Without disabling recursive dependency capture,
        // the charts group would also swallow React, forcing recharts into the entry bundle.
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: 'vendor-react', test: (id: string) => REACT_CORE.has(pkgOf(id) ?? ''), priority: 20 },
            {
              name: 'vendor-charts',
              test: (id: string) => {
                const pkg = pkgOf(id)
                return Boolean(pkg && (CHART_DEPS.has(pkg) || pkg.startsWith('d3-')))
              },
              priority: 10,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    exclude: ['e2e/**', 'node_modules/**'],
  },
})
