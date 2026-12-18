import type { PlaywrightTestConfig } from '@playwright/test';

// Réglages communs aux deux configurations (ADR 007) : playwright.config.ts (complète) et playwright.simule.config.ts.
// PHP : la commande `php` doit être dans le PATH (en CI c'est le cas ; en local, ajouter le dossier de PHP au PATH,
// par exemple C:\php84). Aucun chemin n'est écrit ici.
export const API_PORT = 8001;
export const FRONTEND_PORT = 4173;
export const API_ORIGIN = `http://127.0.0.1:${API_PORT}`;
export const FRONTEND_ORIGIN = `http://127.0.0.1:${FRONTEND_PORT}`;

export const commun: PlaywrightTestConfig = {
  testDir: './tests/web',
  testMatch: '**/*.spec.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: FRONTEND_ORIGIN,
    channel: 'chrome',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    locale: 'fr-FR',
  },
};

/**
 * Le frontend construit pour les tests (dist-test/, adresse de l'API = 8001) puis servi par l'aperçu :
 * c'est lui qui fait foi pour les en-têtes (CSP stricte). Le build est refait à chaque lancement.
 */
export const frontendServer = {
  command: `npx vite build --outDir dist-test && npx vite preview --outDir dist-test --port ${FRONTEND_PORT} --strictPort`,
  url: `${FRONTEND_ORIGIN}/connexion`,
  env: { VITE_API_URL: API_ORIGIN },
  reuseExistingServer: false,
  timeout: 120_000,
  stdout: 'ignore' as const,
  stderr: 'pipe' as const, // le message de build qui nomme VITE_API_URL (CA191) doit rester visible
};
