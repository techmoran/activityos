import { defineConfig } from '@playwright/test';
// No webServer: this suite must never start or reuse the protected runtimes.
export default defineConfig({ testDir: './e2e', testMatch: 'settings-policy-isolated.spec.ts', workers: 1, fullyParallel: false, timeout: 120000, expect: { timeout: 10000 }, use: { baseURL: 'http://127.0.0.1:3437', browserName: 'chromium', timezoneId: 'Asia/Tokyo', trace: 'retain-on-failure' } });
