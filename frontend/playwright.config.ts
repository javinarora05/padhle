import { defineConfig } from '@playwright/test'

// Defaults to the Vite dev server. Set E2E_PREVIEW=1 to have Playwright serve the production
// build (`npm run build` first) via `vite preview`, which proxies /api to VITE_API_PROXY_TARGET.
const usePreview = process.env.E2E_PREVIEW === '1'
const baseURL =
  process.env.PLAYWRIGHT_BASE_URL || (usePreview ? 'http://127.0.0.1:4173' : 'http://localhost:5173')

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL,
    headless: true,
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  webServer: usePreview
    ? {
        command: 'npx vite preview --port 4173 --strictPort --host 127.0.0.1',
        url: 'http://127.0.0.1:4173',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      }
    : undefined,
})
