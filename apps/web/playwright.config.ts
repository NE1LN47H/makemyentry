import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import { resolve } from 'node:path';

dotenv.config({ path: resolve(__dirname, '../../.env') });

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.CI ? {} : { channel: 'chrome' }),
      },
    },
  ],
  webServer: [
    {
      command: 'node ../api/dist/main.js',
      cwd: __dirname,
      url: 'http://localhost:4000/api/v1/health',
      reuseExistingServer: true,
      timeout: 60_000,
      env: {
        NODE_ENV: 'development',
        PORT: '4000',
        CORS_ORIGIN: 'http://localhost:3000',
        DATABASE_URL: process.env.DATABASE_URL ?? '',
        JWT_ACCESS_SECRET:
          process.env.JWT_ACCESS_SECRET ??
          'playwright-e2e-jwt-access-secret-min-32-chars',
      },
    },
    {
      command: 'node ./node_modules/next/dist/bin/next start -p 3000',
      cwd: __dirname,
      url: 'http://localhost:3000',
      reuseExistingServer: true,
      timeout: 60_000,
      env: {
        NEXT_PUBLIC_API_URL: 'http://localhost:4000/api/v1',
      },
    },
  ],
});
