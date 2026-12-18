import { defineConfig } from '@playwright/test';
import { API_ORIGIN, API_PORT, commun, FRONTEND_ORIGIN, frontendServer } from './playwright.commun.config.ts';

// Configuration complète : deux serveurs, dont l'API réelle en environnement test pour le parcours réel (CA210).
// PHPUnit et ces tests ne tournent jamais en même temps : ils partagent la base pilote_test.
// variables_order=EGPCS : sans lui, php -S peut ignorer APP_ENV et utiliser la base de développement (ADR 004, essai 4).
export default defineConfig({
  ...commun,
  globalSetup: './tests/web/global-setup.ts',
  webServer: [
    {
      command: `php -d variables_order=EGPCS -S 127.0.0.1:${API_PORT} -t public`,
      cwd: '../backend',
      url: `${API_ORIGIN}/api/tasks`, // 401 sans jeton : l'API répond
      env: { APP_ENV: 'test', CORS_ALLOW_ORIGIN: FRONTEND_ORIGIN },
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: 'ignore',
      stderr: 'ignore',
    },
    frontendServer,
  ],
});
