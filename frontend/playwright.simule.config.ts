import { defineConfig } from '@playwright/test';
import { commun, frontendServer } from './playwright.commun.config.ts';

// Tests à API simulée (page.route) : ni PHP, ni base, ni serveur d'API, ni globalSetup. Seul le frontend est lancé.
// Le parcours réel est exclu : il a besoin du vrai backend.
export default defineConfig({
  ...commun,
  testIgnore: '**/parcours-reel.spec.ts',
  webServer: frontendServer,
});
