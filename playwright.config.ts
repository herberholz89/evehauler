import { defineConfig, devices } from '@playwright/test';

const PORT = 8788;
const isCi = Boolean(process.env['CI']);

/** Runs against the built site, served by the real Worker with a saved market sample. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: isCi ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', actionTimeout: 5_000 },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `node scripts/seed-local.ts ../../e2e/fixtures/quiet --persist-to .wrangler/e2e && npx wrangler dev --port ${PORT} --persist-to .wrangler/e2e`,
    cwd: 'apps/worker',
    url: `http://localhost:${PORT}/prices/index.json`,
    timeout: 60_000,
  },
});
