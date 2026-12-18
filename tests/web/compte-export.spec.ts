// Export des données (ADR 005, tâche 10) : CA95, CA98, CA99, CA101 à CA103 et essai 6 (téléchargement par blob: sous la CSP).
// La simulation de GET /api/account/export est dans support.ts ; le vrai serveur est dans parcours-reel.spec.ts.

import type { Download, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ALICE, BOB, expect, PASSWORD, problem, signInAs, storedSession, test, type FakeApi } from './support';

const EXPORT = /^\/api\/account\/export$/;
const EXPORT_BUTTON = 'Télécharger mes données';

interface Probe {
  downloads: Download[];
  blobsCreated: () => Promise<number>;
  requestUrls: string[];
}

/** Compte les téléchargements, les blob: fabriqués par la page et toutes les adresses demandées. */
async function observe(page: Page): Promise<Probe> {
  const probe: Probe = {
    downloads: [],
    requestUrls: [],
    blobsCreated: () => page.evaluate(() => Number(Reflect.get(window, '__blobs') ?? 0)),
  };
  page.on('download', (download) => probe.downloads.push(download));
  page.on('request', (request) => probe.requestUrls.push(request.url()));
  return probe;
}

/** À appeler avant d'ouvrir l'écran : la page compte ses appels à URL.createObjectURL. */
async function countBlobs(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const original = URL.createObjectURL.bind(URL);
    Reflect.set(window, '__blobs', 0);
    URL.createObjectURL = (object: Blob | MediaSource) => {
      Reflect.set(window, '__blobs', Number(Reflect.get(window, '__blobs')) + 1);
      return original(object);
    };
  });
}

async function readDownload(download: Download): Promise<string> {
  const path = await download.path();
  return readFileSync(path, 'utf8');
}

function exportRequests(api: FakeApi) {
  return api.callsTo('GET', EXPORT);
}

test.describe('Export des données (CA95 à CA103)', () => {
  test('CA95 : 25 tâches, vrai téléchargement mes-donnees.json identique à la réponse, jeton en en-tête seulement (CA118)', async ({ page, api, diagnostics }) => {
    api.addTasks(ALICE, 25, (i) => ({ title: `Tâche ${i + 1} <b>é</b>`, description: i === 0 ? 'Accentuée & <i>HTML</i>' : null }));
    api.addTask(BOB, { title: 'Secret de Bob' });
    await countBlobs(page);
    const probe = await observe(page);
    const token = await signInAs(page, api, ALICE, '/compte');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: EXPORT_BUTTON }).click(),
    ]);

    expect(download.suggestedFilename()).toBe('mes-donnees.json');
    expect(download.url()).toMatch(/^blob:/);
    expect(await download.failure()).toBeNull();
    const content = await readDownload(download);
    expect(api.exports).toHaveLength(1);
    expect(content).toBe(api.exports[0]);
    const parsed: unknown = JSON.parse(content);
    expect(parsed).toMatchObject({ account: { email: ALICE } });
    const tasks = (parsed as { tasks: { title: string }[] }).tasks;
    expect(tasks).toHaveLength(25);
    expect(content).toContain('<b>é</b>');
    expect(content).not.toContain('Secret de Bob');
    expect(content).not.toMatch(/password|token|bob@example\.com/i);

    // Un seul appel, avec l'en-tête Authorization, sans paramètre ; aucun jeton dans une adresse, ni dans le blob:.
    const [call] = exportRequests(api);
    expect(exportRequests(api)).toHaveLength(1);
    expect(call?.token).toBe(token);
    expect(call?.query.toString()).toBe('');
    for (const url of [...probe.requestUrls, download.url(), page.url()]) {
      expect(url, 'jeton dans une adresse').not.toContain(token);
    }
    expect(await probe.blobsCreated()).toBe(1);
    await expect(page.getByRole('status').or(page.getByRole('alert'))).toContainText('Le téléchargement de mes-donnees.json a commencé.');
    expect(diagnostics.everything.join('\n')).not.toContain(token);
  });

  test('CA95 : le téléchargement ne modifie rien (CA101) et l\'écran reste utilisable', async ({ page, api }) => {
    api.addTasks(ALICE, 3);
    const before = JSON.stringify(api.tasks);
    await signInAs(page, api, ALICE, '/compte');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: EXPORT_BUTTON }).click()]);
    await readDownload(download);
    expect(JSON.stringify(api.tasks)).toBe(before);
    expect(api.calls.filter((call) => call.method !== 'GET')).toEqual([]);
    expect(api.users.has(ALICE)).toBe(true);
    await expect(page.getByRole('button', { name: EXPORT_BUTTON })).toBeEnabled();
    expect(await storedSession(page)).not.toBeNull();
  });

  test('CA98 : un compte sans tâche reçoit un fichier valide avec « tasks » vide', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/compte');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: EXPORT_BUTTON }).click()]);
    const content = await readDownload(download);
    expect(content).toBe(api.exports[0]);
    const parsed = JSON.parse(content) as { account: { email: string }; tasks: unknown[] };
    expect(parsed.account.email).toBe(ALICE);
    expect(parsed.tasks).toEqual([]);
  });

  test('CA101 : le bouton est désactivé pendant le téléchargement, une seule requête part, puis il redevient actif', async ({ page, api }) => {
    api.addTask(ALICE);
    await signInAs(page, api, ALICE, '/compte');
    const hold = api.hold('GET', EXPORT);
    const button = page.getByRole('button', { name: EXPORT_BUTTON });
    await button.click();
    const busy = page.getByRole('button', { name: 'Téléchargement…' });
    await expect(busy).toBeDisabled(); // aria-disabled="true" : le bouton reste focalisable
    await expect(busy).toHaveAttribute('aria-disabled', 'true');
    await busy.click({ force: true }).catch(() => undefined); // un second clic ne doit rien envoyer
    await page.keyboard.press('Enter');
    expect(exportRequests(api)).toHaveLength(1);

    const download = page.waitForEvent('download');
    hold.release();
    await download;
    await expect(page.getByRole('button', { name: EXPORT_BUTTON })).toBeEnabled();
    expect(exportRequests(api)).toHaveLength(1);
  });

  test('CA102 : 429 avec délai, message de CA79, aucun fichier, on peut réessayer ensuite', async ({ page, api }) => {
    await countBlobs(page);
    const probe = await observe(page);
    await signInAs(page, api, ALICE, '/compte');
    api.respondOnce('GET', EXPORT, problem(429, 'Trop de tentatives.', undefined, { 'Retry-After': '1800', 'Cache-Control': 'no-store' }));
    await page.getByRole('button', { name: EXPORT_BUTTON }).click();
    await expect(page.getByRole('alert')).toHaveText('Trop de tentatives. Réessayez dans 30 minutes.');
    expect(probe.downloads).toHaveLength(0);
    expect(await probe.blobsCreated()).toBe(0);
    expect(api.exports).toHaveLength(0);
    await expect(page.getByRole('button', { name: EXPORT_BUTTON })).toBeEnabled();
    expect(await storedSession(page)).not.toBeNull();

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: EXPORT_BUTTON }).click()]);
    expect(await readDownload(download)).toBe(api.exports[0]);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('CA102 : 429 sans délai lisible, message sans délai chiffré', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/compte');
    api.respondOnce('GET', EXPORT, problem(429, 'Trop de tentatives.'));
    await page.getByRole('button', { name: EXPORT_BUTTON }).click();
    await expect(page.getByRole('alert')).toHaveText('Trop de tentatives. Réessayez dans quelques instants.');
  });

  test('CA103 : coupure réseau, message de CA78, aucun fichier, aucun blob fabriqué', async ({ page, api }) => {
    await countBlobs(page);
    const probe = await observe(page);
    await signInAs(page, api, ALICE, '/compte');
    api.respondOnce('GET', EXPORT, 'abort');
    await page.getByRole('button', { name: EXPORT_BUTTON }).click();
    await expect(page.getByRole('alert')).toHaveText('Service injoignable, réessayez.');
    await page.waitForTimeout(500);
    expect(probe.downloads).toHaveLength(0);
    expect(await probe.blobsCreated()).toBe(0);
    await expect(page.getByText('a commencé')).toHaveCount(0);
    await expect(page.getByRole('button', { name: EXPORT_BUTTON })).toBeEnabled();
    expect(await storedSession(page)).not.toBeNull();
  });

  test('CA103 : lecture du corps interrompue, message de CA80, aucun fichier proposé ni blob fabriqué', async ({ page, api }) => {
    // page.route ne sait pas couper un corps en cours de route (un Content-Length trop grand est livré tel quel) :
    // on fait échouer la lecture elle-même, comme le fait le navigateur quand la connexion tombe pendant le corps.
    await page.addInitScript(() => {
      const read = Response.prototype.blob;
      Response.prototype.blob = function blob(this: Response) {
        return this.url.endsWith('/api/account/export') ? Promise.reject(new TypeError('network error')) : read.call(this);
      };
    });
    await countBlobs(page);
    const probe = await observe(page);
    await signInAs(page, api, ALICE, '/compte');
    await page.getByRole('button', { name: EXPORT_BUTTON }).click();
    await expect(page.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
    await page.waitForTimeout(500);
    expect(exportRequests(api)).toHaveLength(1);
    expect(probe.downloads).toHaveLength(0);
    expect(await probe.blobsCreated()).toBe(0);
    await expect(page.getByText('a commencé')).toHaveCount(0);
    await expect(page.getByRole('button', { name: EXPORT_BUTTON })).toBeEnabled();
    expect(await storedSession(page)).not.toBeNull();
  });

  test('CA103 : écran quitté (déconnexion) pendant la lecture du corps, aucun téléchargement ni blob fabriqué', async ({ page, api }) => {
    // La lecture du corps est retenue puis rend un fichier valide : seul le signal annulé doit empêcher le téléchargement.
    await page.addInitScript(() => {
      const read = Response.prototype.blob;
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      Reflect.set(window, '__releaseBody', () => release());
      Response.prototype.blob = function blob(this: Response) {
        return this.url.endsWith('/api/account/export') ? gate.then(() => new Blob(['{}'])) : read.call(this);
      };
    });
    await countBlobs(page);
    const probe = await observe(page);
    await signInAs(page, api, ALICE, '/compte');
    await page.getByRole('button', { name: EXPORT_BUTTON }).click();
    await expect(page.getByRole('button', { name: 'Téléchargement…' })).toBeVisible();
    expect(exportRequests(api)).toHaveLength(1);
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL('/connexion');
    await page.evaluate(() => Reflect.get(window, '__releaseBody')());
    await page.waitForTimeout(500);
    expect(probe.downloads).toHaveLength(0);
    expect(await probe.blobsCreated()).toBe(0);
    expect(await storedSession(page)).toBeNull();
  });

  test('CA103 : 500 sans détail technique, aucun fichier', async ({ page, api }) => {
    const probe = await observe(page);
    await signInAs(page, api, ALICE, '/compte');
    api.respondOnce('GET', EXPORT, { status: 500, contentType: 'application/problem+json', body: { detail: `trace interne ${PASSWORD}` } });
    await page.getByRole('button', { name: EXPORT_BUTTON }).click();
    await expect(page.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
    await expect(page.locator('body')).not.toContainText('trace interne');
    expect(probe.downloads).toHaveLength(0);
  });

  test('CA99 : 401 (jeton refusé), session expirée, retour à la connexion, aucun fichier', async ({ page, api }) => {
    await countBlobs(page);
    const probe = await observe(page);
    const token = await signInAs(page, api, ALICE, '/compte');
    api.revokeAllTokens();
    await page.getByRole('button', { name: EXPORT_BUTTON }).click();
    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('status')).toHaveText('Votre session a expiré. Reconnectez-vous pour continuer.');
    expect(await storedSession(page)).toBeNull();
    expect(await page.content()).not.toContain(token);
    expect(probe.downloads).toHaveLength(0);
    expect(api.exports).toHaveLength(0);
    expect(exportRequests(api)).toHaveLength(1);
  });

  test('CA99 : sans connexion, l\'écran Compte n\'est pas atteint et aucun export n\'est demandé', async ({ page, api }) => {
    await page.goto('/compte');
    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('button', { name: EXPORT_BUTTON })).toHaveCount(0);
    expect(exportRequests(api)).toHaveLength(0);
  });

  test('Essai 6 : la CSP existe, autorise le blob: pour le téléchargement, et aucune violation ni erreur n\'apparaît', async ({ page, api, diagnostics }) => {
    api.addTasks(ALICE, 2);
    await signInAs(page, api, ALICE, '/connexion');
    const response = await page.goto('/compte');
    const csp = response?.headers()['content-security-policy'] ?? '';
    expect(csp, 'en-tête Content-Security-Policy de la page').not.toBe('');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: EXPORT_BUTTON }).click()]);
    expect(await readDownload(download)).toBe(api.exports[0]);
    await expect(page.getByText('Le téléchargement de mes-donnees.json a commencé.')).toBeVisible();
    await page.waitForTimeout(1500); // le blob: est révoqué après une seconde : aucune erreur ne doit suivre
    expect(diagnostics.errors).toEqual([]);
    expect(diagnostics.everything.filter((line) => /Content Security Policy|Violation CSP/i.test(line))).toEqual([]);
  });
});

test.describe('Export avec étiquettes (CA179)', () => {
  interface ExportedDocument {
    account: { email: string };
    labels: { id: number; name: string }[];
    tasks: { title: string; labels: { id: number; name: string }[] }[];
  }

  test('CA179 : toutes les étiquettes y figurent (même inutilisées), chaque tâche porte les siennes, rien d\'un autre compte, UTF-8 conservé', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const ete = api.addLabel(ALICE, 'Été ☀️');
    api.addLabel(ALICE, '<b>inutilisée</b>');
    api.addLabel(BOB, 'Secret de Bob');
    api.attach(api.addTask(ALICE, { title: 'Étiquetée' }), travail, ete);
    api.addTask(ALICE, { title: 'Nue' });
    api.attach(api.addTask(BOB, { title: 'Tâche de Bob' }), api.labels.find((label) => label.owner === BOB) ?? travail);
    await signInAs(page, api, ALICE, '/compte');

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: EXPORT_BUTTON }).click()]);
    const content = await readDownload(download);

    expect(content).toBe(api.exports[0]);
    const parsed = JSON.parse(content) as ExportedDocument;
    expect(parsed.labels.map((label) => label.name).sort()).toEqual(['<b>inutilisée</b>', 'Travail', 'Été ☀️'].sort());
    expect(parsed.labels.every((label) => typeof label.id === 'number')).toBe(true);
    const byTitle = new Map(parsed.tasks.map((task) => [task.title, task.labels.map((label) => label.name)]));
    expect(byTitle.get('Étiquetée')).toEqual(['Été ☀️', 'Travail']);
    expect(byTitle.get('Nue')).toEqual([]);
    expect(content).toContain('Été ☀️'); // UTF-8 conservé, jamais échappé
    expect(content).not.toContain('Secret de Bob');
    expect(content).not.toContain('Tâche de Bob');
    expect(content).not.toMatch(/password|token/i);
  });

  test('CA179 : sans étiquette, « labels » est une liste vide et le fichier reste valide', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Seule' });
    await signInAs(page, api, ALICE, '/compte');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: EXPORT_BUTTON }).click()]);
    const parsed = JSON.parse(await readDownload(download)) as ExportedDocument;
    expect(parsed.labels).toEqual([]);
    expect(parsed.tasks).toHaveLength(1);
    expect(parsed.tasks[0]?.labels).toEqual([]);
  });

  test('CA179 : le téléchargement ne modifie ni étiquette ni lien (CA101)', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const task = api.addTask(ALICE);
    api.attach(task, travail);
    const before = JSON.stringify({ labels: api.labels, tasks: api.tasks });
    await signInAs(page, api, ALICE, '/compte');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: EXPORT_BUTTON }).click()]);
    await readDownload(download);
    expect(JSON.stringify({ labels: api.labels, tasks: api.tasks })).toBe(before);
    expect(api.calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });
});
