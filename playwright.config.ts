import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

// Isolated acceptance receives every setting from its owned environment.
if (!process.env.PLAYWRIGHT_ISOLATED && existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  testDir: './tests/browser',
  outputDir: './test-results/browser',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  timeout: 45_000,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.APP_ORIGIN ?? 'http://localhost:5173',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
    actionTimeout: 8_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  },
});
