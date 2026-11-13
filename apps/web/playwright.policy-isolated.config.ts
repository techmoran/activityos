import { defineConfig } from '@playwright/test';
// Deliberately no webServer: never starts/reuses the protected 3000/4000 runtimes.
export default defineConfig({ testDir: './e2e', testMatch: 'credit-policy-isolated.spec.ts', workers: 1, fullyParallel: false, timeout: 60000, expect: { timeout: 10000 }, use: { baseURL: 'http://127.0.0.1:3417', browserName: 'chromium', trace: 'retain-on-failure' } });
