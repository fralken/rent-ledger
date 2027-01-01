import { defineConfig, devices } from '@playwright/test'

const url = 'http://localhost:4180/rent-ledger/'

// Tests run on their own production build, with made-up Google values.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  timeout: 20_000,
  use: { baseURL: url, actionTimeout: 5_000, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --port 4180 --strictPort',
    url,
    reuseExistingServer: false,
    env: {
      VITE_GOOGLE_CLIENT_ID: 'test-client',
      VITE_GOOGLE_API_KEY: 'test-key',
      VITE_GOOGLE_APP_ID: 'test-app',
    },
  },
})
