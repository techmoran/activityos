import { defineConfig } from '@playwright/test';
// Explicitly prepared isolated runtime only; never launch/reuse original 3000/4000.
export default defineConfig({ testDir: './e2e', testMatch: ['schedule-class-isolated.spec.ts', 'legacy-generation-containment-isolated.spec.ts', 'schedule-class-refinements-isolated.spec.ts'], workers: 1, fullyParallel: false, timeout: 60000, expect: { timeout: 10000 }, use: { baseURL: 'http://127.0.0.1:3447', browserName: 'chromium', trace: 'retain-on-failure' } });
