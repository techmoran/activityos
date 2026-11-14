import { defineConfig } from '@playwright/test';
// Never starts or reuses the protected 3000/4000 runtimes.
export default defineConfig({ testDir: './e2e', testMatch: 'legacy-generation-containment-isolated.spec.ts', workers: 1, fullyParallel: false, timeout: 60000, expect: { timeout: 10000 }, use: { baseURL: 'http://127.0.0.1:3447', browserName: 'chromium', trace: 'retain-on-failure' } });
