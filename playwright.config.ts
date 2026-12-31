import { defineConfig, devices } from '@playwright/test'

const url = 'http://localhost:4173/rent-ledger/'

// Runs against the production build: run "npm run build" first.
export default defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: url },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: 'npm run preview', url, reuseExistingServer: false },
})
