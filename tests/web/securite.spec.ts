// En-têtes de la page (essai 1), détection des erreurs et de la CSP (essai 5), simulation étanche.

import { expect, test } from './support';

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

test.describe('Page servie par Symfony', () => {
  for (const path of ['/', '/connexion', '/inscription', '/compte', '/taches', '/taches/12', '/taches/nouvelle']) {
    test(`${path} : 200, HTML, quatre en-têtes de sécurité`, async ({ request }) => {
      const response = await request.get(path);
      expect(response.status()).toBe(200);
      const headers = response.headers();
      expect(headers['content-type']).toMatch(/^text\/html/);
      expect(headers['content-security-policy']).toBe(CSP);
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['referrer-policy']).toBe('no-referrer');
      expect(headers['cache-control']).toContain('no-store');
    });
  }

  test('essai 1 : /build/app.js servi en JavaScript, /build/absent.js en 404, adresse hors liste en 404', async ({ request }) => {
    const script = await request.get('/build/app.js');
    expect(script.status()).toBe(200);
    expect(script.headers()['content-type']).toMatch(/javascript/);
    expect((await request.get('/build/absent.js')).status()).toBe(404);
    expect((await request.get('/hors-api')).status()).toBe(404);
  });

  test('/favicon.ico existe, donc la console reste propre', async ({ request }) => {
    const response = await request.get('/favicon.ico');
    expect(response.status()).toBeLessThan(400);
  });

  test('essai 4 : le serveur est en environnement test (/_error/500 répond 404)', async ({ request }) => {
    expect((await request.get('/_error/500')).status()).toBe(404);
  });

  test('essai 5 : aucun écran ne produit d\'erreur de console ni de violation CSP', async ({ page, api, diagnostics }) => {
    api.addTasks('alice@example.com', 3);
    for (const path of ['/', '/connexion', '/inscription']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
    await page.goto('/connexion');
    await page.getByLabel('Adresse e-mail').fill('alice@example.com');
    await page.getByLabel('Mot de passe', { exact: true }).fill('mot-de-passe-long-1');
    api.addUser('alice@example.com');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    for (const path of ['/taches', '/taches/nouvelle', '/taches/1', '/taches/0', '/compte']) {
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

  test('une requête /api/ non prévue est refusée par la simulation, elle n\'atteint pas le serveur', async ({ page, api }) => {
    await page.goto('/connexion');
    const status = await page.evaluate(async () => (await fetch('/api/route-inconnue')).status);
    expect(status).toBe(599); // le vrai serveur répondrait 404
    expect(api.unexpected).toEqual(['GET /api/route-inconnue']);
    api.unexpected.length = 0;
  });
});
