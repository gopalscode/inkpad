import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173/inkpad/',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'webkit-ipad', use: { ...devices['iPad Pro 11'] } },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/inkpad/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
