import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'iphone-webkit', use: { ...devices['iPhone 14'] } }
  ],
  webServer: [
    { command: 'node tests/support/auth-fixture.mjs', port: 54349 },
    { command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort', url: baseURL, timeout: 30_000 }
  ]
});
