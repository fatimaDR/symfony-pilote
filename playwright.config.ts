import { defineConfig } from '@playwright/test';

// Le serveur de test est lancé ici. Lancer `npm run build` avant : les tests utilisent public/build/.
// variables_order=EGPCS : sans lui, php -S peut ignorer APP_ENV et utiliser la base de développement (ADR 004, essai 4).
const PORT = 8001;

export default defineConfig({
  testDir: './tests/web',
  testMatch: '**/*.spec.ts',
  globalSetup: './tests/web/global-setup.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: 'chrome',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    locale: 'fr-FR',
  },
  webServer: {
    command: `php -d variables_order=EGPCS -S 127.0.0.1:${PORT} -t public`,
    url: `http://127.0.0.1:${PORT}/connexion`,
    env: { APP_ENV: 'test' },
    reuseExistingServer: false,
    timeout: 30_000,
    stdout: 'ignore',
    stderr: 'ignore',
  },
});
