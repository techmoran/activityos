import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: 'http://localhost:3000',
    browserName: 'chromium',
    trace: 'retain-on-failure'
  },
  webServer: [
    {
      command: 'pnpm --filter @activityos/api dev',
      url: 'http://127.0.0.1:4000/api/v1/health',
      cwd: '../..',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000
    },
    {
      command: 'pnpm --filter @activityos/web dev',
      url: 'http://127.0.0.1:3000',
      cwd: '../..',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000
    }
  ]
});
