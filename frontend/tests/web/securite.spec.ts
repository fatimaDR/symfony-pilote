// En-têtes de la page servie par l'aperçu du build (CA201 à CA203, CA205, CA207, CA208, CA220), détection des erreurs
// et de la CSP (essai 5), simulation étanche. Le serveur de l'API n'est pas lancé ici : seule la page est interrogée.

import { checkPageHeaders } from './en-tetes';
import { ALICE, API_ORIGIN, expect, loginThroughForm, test } from './support';

const CSP = `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' ${API_ORIGIN}; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

/** Les neuf adresses du CA206, le titre exact (h1) de l'écran affiché, et si l'adresse est réservée (CA54 : retour à /connexion sans session). */
const SCREENS: [string, string, boolean][] = [
  ['/', 'Accueil', false],
  ['/connexion', 'Connexion', false],
  ['/inscription', 'Inscription', false],
  ['/taches', 'Connexion', true],
  ['/taches/nouvelle', 'Connexion', true],
  ['/taches/12', 'Connexion', true],
  ['/compte', 'Connexion', true],
  ['/etiquettes', 'Connexion', true],
  ['/donnees-personnelles', 'Données personnelles', false],
];

test.describe('Page servie par l\'aperçu du build', () => {
  for (const [path] of SCREENS) {
    test(`${path} : 200, HTML, quatre en-têtes de sécurité (CA201, CA202)`, async ({ request }) => {
      const response = await request.get(path);
      expect(response.status()).toBe(200);
      const headers = response.headers();
      expect(headers['content-type']).toMatch(/^text\/html/);
      expect(headers['content-security-policy']).toBe(CSP);
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['referrer-policy']).toBe('no-referrer');
      expect(headers['cache-control']).toContain('no-store');
      expect(checkPageHeaders(headers, API_ORIGIN)).toEqual([]); // CA205 : le même contrôle, éprouvé dans configuration.spec.ts
    });
  }

  for (const [path, heading, reserved] of SCREENS) {
    test(`CA207 : ${path} ouverte directement affiche son écran, avec les en-têtes, sans violation de CSP`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      expect(response?.headers()['content-security-policy']).toBe(CSP);
      const title = page.getByRole('heading', { level: 1, name: heading, exact: true });
      await expect(title).toBeVisible();
      const expected = reserved ? '/connexion' : path; // CA54 : adresse réservée sans session, retour à la connexion
      expect(new URL(page.url()).pathname).toBe(expected);
    });
  }

  for (const path of ['/page-inexistante', '/taches/abc', '/hors-api', '/build/app.js']) {
    test(`CA208 : adresse inconnue ${path} : 200, écran « Page introuvable », mêmes en-têtes`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      expect(response?.headers()['content-security-policy']).toBe(CSP);
      expect(response?.headers()['x-content-type-options']).toBe('nosniff');
      await expect(page.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
      await expect(page.getByRole('link', { name: /accueil/i })).toBeVisible();
    });
  }

  test('essai 1 (ADR 007, essai 9) : les fichiers sont dans /assets/ à empreinte, servis en JavaScript ; un fichier absent n\'est pas servi comme JavaScript, avec nosniff', async ({ request, page }) => {
    await page.goto('/connexion');
    const src = await page.locator('script[src]').first().getAttribute('src');
    expect(src).toMatch(/^\/assets\/[\w-]+\.js$/);
    const script = await request.get(src ?? '');
    expect(script.status()).toBe(200);
    expect(script.headers()['content-type']).toMatch(/javascript/);
    expect(script.headers()['content-security-policy']).toBe(CSP);
    const absent = await request.get('/assets/absent.js');
    expect(absent.headers()['content-type'] ?? '').not.toMatch(/javascript/);
    expect(absent.headers()['x-content-type-options']).toBe('nosniff');
    expect((await request.get('/build/app.js')).headers()['content-type'] ?? '').not.toMatch(/javascript/); // l'ancien emplacement n''existe plus
  });

  test('/favicon.ico existe, donc la console reste propre', async ({ request }) => {
    const response = await request.get('/favicon.ico');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type'] ?? '').not.toMatch(/^text\/html/);
  });

  test('CA220 : aucune réponse de la page ne pose de cookie', async ({ request, page }) => {
    for (const path of ['/', '/connexion', '/favicon.ico']) {
      expect((await request.get(path)).headers()['set-cookie']).toBeUndefined();
    }
    await page.goto('/connexion');
    expect(await page.context().cookies()).toEqual([]);
  });

  test('essai 5 : aucun écran ne produit d\'erreur de console ni de violation CSP', async ({ page, api, diagnostics }) => {
    api.addTasks('alice@example.com', 3);
    for (const path of ['/', '/connexion', '/inscription', '/donnees-personnelles']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
    await page.goto('/connexion');
    await page.getByLabel('Adresse e-mail').fill('alice@example.com');
    await page.getByLabel('Mot de passe', { exact: true }).fill('mot-de-passe-long-1');
    api.addUser('alice@example.com');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    for (const path of ['/taches', '/taches/nouvelle', '/taches/1', '/taches/0', '/compte', '/etiquettes', '/donnees-personnelles', '/page-inexistante']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
    expect(diagnostics.errors).toEqual([]);
  });

  test('la page n\'utilise ni script ni style en ligne ni ressource tierce', async ({ page }) => {
    await page.goto('/connexion');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const inventory = await page.evaluate(() => ({
      inlineScripts: [...document.scripts].filter((script) => script.src === '').length,
      inlineStyles: document.querySelectorAll('style, [style]').length,
      external: [...document.querySelectorAll<HTMLElement>('script[src], link[href], img[src]')]
        .map((element) => element.getAttribute('src') ?? element.getAttribute('href') ?? '')
        .filter((url) => !url.startsWith('/')),
      handlers: [...document.querySelectorAll('*')].filter((element) => element.getAttributeNames().some((name) => name.startsWith('on'))).length,
    }));
    expect(inventory).toEqual({ inlineScripts: 0, inlineStyles: 0, external: [], handlers: 0 });
  });
});

test.describe('Les garde-fous des tests eux-mêmes fonctionnent', () => {
  test('un script en ligne est bloqué par la CSP et la violation est détectée', async ({ page, diagnostics }) => {
    await page.goto('/connexion');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.__injecte = true';
      document.head.append(script);
    });
    await expect.poll(() => diagnostics.errors.length).toBeGreaterThan(0);
    expect(diagnostics.errors.join(' ')).toMatch(/Content Security Policy|Violation CSP/);
    expect(await page.evaluate(() => Reflect.get(window, '__injecte'))).toBeUndefined();
    diagnostics.forget();
  });

  test('une erreur JavaScript de la page est détectée', async ({ page, diagnostics }) => {
    await page.goto('/connexion');
    await page.evaluate(() => {
      setTimeout(() => {
        throw new Error('erreur volontaire');
      }, 0);
    });
    await expect.poll(() => diagnostics.errors.join(' ')).toContain('erreur volontaire');
    diagnostics.forget();
  });

  test('une requête /api/ non prévue est refusée par la simulation, elle n\'atteint aucun serveur', async ({ page, api }) => {
    await page.goto('/connexion');
    const status = await page.evaluate(async (origin) => (await fetch(`${origin}/api/route-inconnue`)).status, API_ORIGIN);
    expect(status).toBe(599); // le vrai serveur répondrait 404
    expect(api.unexpected).toEqual(['GET /api/route-inconnue']);
    api.unexpected.length = 0;
  });

  test('essai 14 : entre deux origines, la simulation ne provoque aucune erreur CORS ; on note si page.route voit les préflights', async ({ page, api }, testInfo) => {
    await loginThroughForm(page, api, ALICE); // POST JSON avec en-tête, puis GET avec Authorization : deux requêtes à préflight
    expect(api.callsTo('POST', /^\/api\/login$/)).toHaveLength(1);
    expect(api.callsTo('GET', /^\/api\/tasks$/).length).toBeGreaterThan(0);
    // Aucune erreur CORS : le fixture diagnostics échoue sinon (console.error « blocked by CORS policy »).
    testInfo.annotations.push({ type: 'préflights vus par page.route', description: String(api.preflights.length) });
    console.log(`essai 14 : préflights vus par page.route = ${api.preflights.length}`);
  });

  test('CA190 : une requête /api/ envoyée au serveur du frontend est signalée comme défaut', async ({ page, api }) => {
    await page.goto('/connexion');
    const status = await page.evaluate(async () => (await fetch('/api/tasks')).status);
    expect(status).toBe(599);
    expect(api.unexpected).toEqual(['GET http://127.0.0.1:4173/api/tasks']);
    api.unexpected.length = 0;
  });

  test('CA202 : une connexion vers une autre origine que l\'API est bloquée par la CSP et la violation est détectée', async ({ page, diagnostics }) => {
    await page.goto('/connexion');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const failed = await page.evaluate(() => fetch('http://127.0.0.1:9').then(() => false, () => true));
    expect(failed).toBe(true);
    await expect.poll(() => diagnostics.errors.join(' ')).toMatch(/Content Security Policy|Violation CSP/);
    diagnostics.forget();
  });
});
