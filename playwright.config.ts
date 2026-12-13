import { defineConfig, devices } from '@playwright/test';

import { normalizeBasePath } from './config/base-path';

const origin = 'http://127.0.0.1:4173';
const basePath = normalizeBasePath(process.env.BASE_PATH);
const baseUrl = new URL(basePath, origin).href;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: baseUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173',
    env: {
      BASE_PATH: basePath,
    },
    url: baseUrl,
    reuseExistingServer: !process.env.CI,
  },
});
