import { defineConfig, devices } from '@playwright/test';

// The browser tests run against the PRODUCTION build (vite build + vite
// preview), not the dev server: the service worker, the /app/ base path,
// the lazy chunks and the precache only exist in a build, and those are
// what a release breaks. E2E_DEV=1 switches back to the dev server for a
// quick local loop.
//
// PW_CHROMIUM_PATH points Playwright at an already-installed Chromium when
// the one matching this Playwright version is not downloaded (sandboxes
// without network). Unset -- the normal case -- Playwright uses its own.
const useDev = !!process.env.E2E_DEV;
const chromiumPath = process.env.PW_CHROMIUM_PATH;
const port = Number(process.env.E2E_PORT) || 5176;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'html',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}),
      },
    },
    // Safari's engine, as a phone: the four flows in flows.spec.js (first
    // visit, backup and restore, the Premium key, Exit Demo) are where a
    // WebKit-only difference loses someone's plan. The rest of the suite
    // is Chromium-only; the engine itself has no browser in it. Opt-in
    // (E2E_WEBKIT=1): WebKit is not installed everywhere, and CI runs it as
    // its own step.
    ...(process.env.E2E_WEBKIT === '1' ? [{
      name: 'webkit-iphone',
      testMatch: /flows\.spec\.js/,
      use: { ...devices['iPhone 13'] },
      // WebKit on the GitHub runner takes roughly twice as long as
      // Chromium through the same flow: Backup and Restore ran 29.0s and
      // then 30.4s against the default 30s budget (2026-12-05, main), and
      // the first visit tripped it on its first attempt in both runs. The
      // slow part is the app under WebKit, not a stuck step, so the budget
      // is what moves; the chromium project keeps the default.
      timeout: 90_000,
    }] : []),
  ],
  webServer: {
    command: useDev
      ? `npm run dev -- --port ${port} --strictPort`
      : `npm run build && npm run preview -- --port ${port} --strictPort`,
    url: `http://localhost:${port}/app/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
