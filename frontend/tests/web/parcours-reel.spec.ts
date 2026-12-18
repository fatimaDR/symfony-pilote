// Parcours avec la vraie API et la base pilote_test (ADR 004, 007) : vérifie que la simulation suit le contrat.
// La page est servie par l'aperçu (4173), l'API tourne sur 8001 : ce sont de vrais appels entre deux origines, donc le CORS (CA211).
// Le serveur tourne en environnement test (global-setup.ts refuse sinon). Aucune donnée de la base de développement.

import type { APIRequestContext, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { API_ORIGIN, expect, FRONTEND_ORIGIN, withDiagnostics as test } from './support';

/** Le backend est un autre dossier : les commandes de la console s'y exécutent (chemin calculé depuis ce fichier, pas depuis le dossier courant). */
const BACKEND = resolve(import.meta.dirname, '../../../backend');
const PASSWORD = 'mot-de-passe-reel-1';

function uniqueEmail(label: string): string {
  return `qa-${label}-${Date.now()}-${randomBytes(3).toString('hex')}@example.com`;
}

/** Les limites d'inscription (5 par heure) sont comptées dans le cache : on les remet à zéro avant le parcours. */
function clearRateLimiters(): void {
  execFileSync('php', ['bin/console', 'cache:pool:clear', 'cache.rate_limiter', '--env=test'], {
    cwd: BACKEND,
    encoding: 'utf8',
    timeout: 60_000,
  });
}

/** Lecture seule sur la base de test (SELECT) : nombre de lignes, pour vérifier les cascades. */
function countInTestDatabase(sql: string): number {
  const output = execFileSync('php', ['bin/console', 'dbal:run-sql', '--env=test', `SELECT CONCAT('N=', COUNT(*)) AS n FROM ${sql}`], {
    cwd: BACKEND,
    encoding: 'utf8',
    timeout: 60_000,
  });
  const match = /N=(\d+)/.exec(output);
  if (match?.[1] === undefined) {
    throw new Error(`Résultat SQL illisible : ${output}`);
  }
  return Number(match[1]);
}

async function apiToken(request: APIRequestContext, email: string): Promise<string | null> {
  const response = await request.post('/api/login', { data: { email, password: PASSWORD } });
  if (response.status() !== 200) {
    return null;
  }
  const body: unknown = await response.json();
  if (typeof body === 'object' && body !== null && 'token' in body && typeof body.token === 'string') {
    return body.token;
  }
  return null;
}

/** Supprime le compte (et ses tâches) s'il existe encore ; ne lève jamais d'erreur. */
async function removeAccount(request: APIRequestContext, email: string): Promise<void> {
  try {
    const token = await apiToken(request, email);
    if (token !== null) {
      await request.post('/api/account/delete', { data: { password: PASSWORD }, headers: { Authorization: `Bearer ${token}` } });
    }
  } catch {
    // rien à nettoyer ou serveur arrêté
  }
}

async function logInThroughForm(page: Page, email: string): Promise<void> {
  await page.goto('/connexion');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL('/taches');
}

test.describe('Parcours réel (vraie API, base pilote_test)', () => {
  test.describe.configure({ mode: 'serial' });

  const owner = uniqueEmail('proprietaire');
  const stranger = uniqueEmail('autre');

  test.beforeAll(() => {
    clearRateLimiters();
  });

  test.afterAll(async ({ playwright }) => {
    // Nettoyage même si le parcours a échoué à mi-chemin.
    const request = await playwright.request.newContext({ baseURL: API_ORIGIN });
    await removeAccount(request, owner);
    await removeAccount(request, stranger);
    await request.dispose();
  });

  test('inscription, connexion, tâches, déconnexion, reconnexion et suppression du compte', async ({ page, playwright }) => {
    test.setTimeout(120_000);
    // Appels directs à l'API (autre origine que la page) : baseURL 8001.
    const request = await playwright.request.newContext({ baseURL: API_ORIGIN });

    // CA190, CA211 : tout ce que la page envoie à /api/ part vers 8001, jamais vers 4173 ; les réponses portent le CORS.
    const pageApiCalls: string[] = [];
    const pageApiResponses: { url: string; allowOrigin: string | undefined; vary: string | undefined }[] = [];
    page.on('request', (sent) => {
      if (new URL(sent.url()).pathname.startsWith('/api/')) {
        pageApiCalls.push(`${sent.method()} ${new URL(sent.url()).origin}`);
      }
    });
    page.on('response', (received) => {
      if (new URL(received.url()).pathname.startsWith('/api/')) {
        const headers = received.headers();
        pageApiResponses.push({ url: received.url(), allowOrigin: headers['access-control-allow-origin'], vary: headers.vary });
      }
    });

    // Un autre utilisateur, avec une tâche, pour vérifier le refus d'accès (créé par l'API : il compte dans la limite d'inscription).
    const registerOther = await request.post('/api/register', { data: { email: stranger, password: PASSWORD } });
    expect(registerOther.status()).toBe(201);
    const otherToken = await apiToken(request, stranger);
    expect(otherToken).not.toBeNull();
    const otherTask = await request.post('/api/tasks', {
      data: { title: 'Secret de l\'autre' },
      headers: { Authorization: `Bearer ${otherToken ?? ''}` },
    });
    expect(otherTask.status()).toBe(201);
    const otherBody: unknown = await otherTask.json();
    const ownLabelIds: number[] = [];
    const otherId = typeof otherBody === 'object' && otherBody !== null && 'id' in otherBody ? Number(otherBody.id) : 0;
    expect(otherId).toBeGreaterThan(0);
    // Une étiquette de l'autre utilisateur, attachée à sa tâche : elle ne doit jamais apparaître chez le propriétaire (CA166).
    const otherLabel = await request.post('/api/labels', { data: { name: "Secret de l'autre" }, headers: { Authorization: `Bearer ${otherToken ?? ''}` } });
    expect(otherLabel.status()).toBe(201);
    const otherLabelBody = (await otherLabel.json()) as { id: number };
    expect(otherLabelBody.id).toBeGreaterThan(0);
    const otherPatch = await request.patch(`/api/tasks/${otherId}`, {
      data: { title: 'Secret de l\'autre', labelIds: [otherLabelBody.id] },
      headers: { Authorization: `Bearer ${otherToken ?? ''}` },
    });
    expect(otherPatch.status()).toBe(200);

    // CA53 : erreurs réelles de l'API
    await page.goto('/inscription');
    await page.getByLabel('Adresse e-mail').fill('pas-un-email');
    await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.locator('#email-error')).toHaveText("L'e-mail n'est pas valide.");

    // CA50 : inscription valide
    await page.getByLabel('Adresse e-mail').fill(owner);
    await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('status')).toContainText('Votre compte est créé');
    await expect(page.getByLabel('Adresse e-mail')).toHaveValue(owner);

    // CA53 : e-mail déjà inscrit, texte réel de l'API
    await page.goto('/inscription');
    await page.getByLabel('Adresse e-mail').fill(owner);
    await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.locator('#email-error')).toHaveText('Cet e-mail est déjà utilisé.');

    // CA52 : identifiants refusés (401 réel)
    await page.goto('/connexion');
    await page.getByLabel('Adresse e-mail').fill(owner);
    await page.getByLabel('Mot de passe', { exact: true }).fill('un-mauvais-mot-de-passe');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Identifiants incorrects.');
    await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveValue('');

    // CA51 : connexion, liste vide (CA62)
    await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL('/taches');
    await expect(page.getByText("Vous n'avez encore aucune tâche.")).toBeVisible();

    // CA65, CA82 : création avec du HTML dans le titre
    await page.getByRole('link', { name: 'Créer ma première tâche' }).click();
    await page.getByLabel('Titre').fill('Réelle <b>x</b>');
    await page.getByLabel('Description (facultative)').fill('<script>window.__xss=1</script>');
    await page.getByLabel('Statut').selectOption('en_cours');
    await page.getByLabel('Priorité').selectOption('haute');
    await page.getByLabel('Échéance (facultative)').fill('2027-03-15');
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page).toHaveURL('/taches');
    const first = page.locator('li.task', { hasText: 'Réelle <b>x</b>' });
    await expect(first).toContainText('En cours');
    await expect(first).toContainText('Haute');
    await expect(first).toContainText('15 mars 2027');
    await expect(page.locator('li.task b')).toHaveCount(0);

    // CA67 : validation réelle du titre trop long (renvoyée par l'API)
    await page.getByRole('link', { name: 'Nouvelle tâche' }).first().click();
    await page.getByLabel('Titre').fill('t'.repeat(121));
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page.locator('#title-error')).toHaveText('Le titre ne doit pas dépasser 120 caractères.');
    await page.getByLabel('Titre').fill('Seconde tâche');
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page.locator('li.task')).toHaveCount(2);
    await expect(page.locator('li.task').first()).toContainText('Seconde tâche'); // la plus récente d'abord
    await expect(page.getByText('2 tâches', { exact: true })).toBeVisible();

    // Étiquettes (ADR 006, tâche 13) : création sur l'écran, attachement, filtre, comparées au vrai serveur.
    await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Étiquettes' }).click();
    await expect(page).toHaveURL('/etiquettes');
    await expect(page.getByText("Vous n'avez encore aucune étiquette.")).toBeVisible(); // CA166 : rien de l'autre compte
    await expect(page.locator('body')).not.toContainText("Secret de l'autre");

    // CA134 : 31 caractères refusés par l'API réelle, erreur près du champ, saisie conservée
    await page.locator('#label-name').fill('a'.repeat(31));
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(page.locator('#label-name-error')).toBeVisible();
    await expect(page.locator('#label-name')).toHaveValue('a'.repeat(31));
    // CA131, CA136 : accents et emoji conservés tels quels ; espaces de trop retirées
    await page.locator('#label-name').fill('  Été   ☀️ ');
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(page.locator('li.label-item', { hasText: 'Été ☀️' })).toContainText('0 tâche');
    await expect(page.locator('#label-name-error')).toHaveCount(0);
    // CA137 : doublon sans casse ni accents, 409 réel affiché près du champ
    await page.locator('#label-name').fill('ETE ☀️');
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(page.locator('#label-name-error')).toHaveText('Cette étiquette existe déjà.');
    await expect(page.locator('li.label-item')).toHaveCount(1);
    await page.locator('#label-name').fill('<b>y</b>');
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(page.locator('li.label-item')).toHaveCount(2);
    await expect(page.locator('li.label-item b')).toHaveCount(0);

    // CA140 : renommage réel, CA141 : casse seule acceptée
    await page.getByRole('button', { name: "Renommer l'étiquette <b>y</b>" }).click();
    await page.getByLabel("Nouveau nom de l'étiquette « <b>y</b> »").fill('Travail');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('li.label-item', { hasText: 'Travail' })).toBeVisible();
    await page.getByRole('button', { name: "Renommer l'étiquette Travail" }).click();
    await page.getByLabel("Nouveau nom de l'étiquette « Travail »").fill('TRAVAIL');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('li.label-item', { hasText: /TRAVAIL/ })).toBeVisible();

    // CA147 : attachement depuis le formulaire de la tâche, la liste montre le nom en texte
    await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Liste' }).click();
    await page.getByRole('link', { name: /^Modifier la tâche Réelle/ }).click();
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group.getByRole('checkbox')).toHaveCount(2);
    await expect(group).not.toContainText("Secret de l'autre");
    await group.getByRole('checkbox', { name: 'Été ☀️' }).check();
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL('/taches');
    await expect(page.locator('li.task', { hasText: 'Réelle <b>x</b>' }).locator('.label-tags li')).toHaveText(['Été ☀️']);
    await expect(page.locator('li.task', { hasText: 'Seconde tâche' }).locator('.label-tags')).toHaveCount(0);

    // CA157, CA158, CA173 : filtre réel, puis ET avec une étiquette que la tâche n'a pas
    await page.getByRole('checkbox', { name: 'Été ☀️' }).check();
    await expect(page).toHaveURL(/\/taches\?label=\d+$/);
    await expect(page.locator('li.task')).toHaveCount(1);
    await expect(page.getByRole('status').filter({ hasText: 'avec cette étiquette' })).toHaveText('1 tâche avec cette étiquette');
    await page.getByRole('checkbox', { name: 'TRAVAIL' }).check();
    await expect(page.getByText('Aucune tâche avec ces étiquettes.')).toBeVisible(); // CA174 : message distinct, la liste n'est pas vide sans filtre
    await expect(page.getByText("Vous n'avez encore aucune tâche.")).toHaveCount(0);
    await page.getByRole('button', { name: 'Retirer le filtre', exact: true }).click(); // CA174
    await expect(page).toHaveURL('/taches');
    await expect(page.locator('li.task')).toHaveCount(2);

    // CA161, CA175 : l'étiquette d'un autre compte donne le même 422 réel qu'une étiquette inexistante, sans rien dire d'elle
    for (const id of [otherLabelBody.id, 987654321]) {
      await page.goto(`/taches?label=${id}`);
      await expect(page.getByText("Cette étiquette n'existe plus. Le filtre correspondant a été retiré.")).toBeVisible();
      await expect(page).toHaveURL('/taches');
      await expect(page.locator('li.task')).toHaveCount(2);
      await expect(page.locator('body')).not.toContainText("Secret de l'autre");
    }
    // CA165 : renommer ou supprimer l'étiquette d'autrui répond comme une étiquette inexistante (code, corps)
    const own = JSON.parse((await page.evaluate(() => sessionStorage.getItem('pilote.session'))) ?? '{}') as { token: string };
    const authorization = { Authorization: `Bearer ${own.token}` };
    for (const method of ['patch', 'delete'] as const) {
      const foreign = await request[method](`/api/labels/${otherLabelBody.id}`, { headers: authorization, ...(method === 'patch' ? { data: { name: 'Volée' } } : {}) });
      const absent = await request[method]('/api/labels/987654321', { headers: authorization, ...(method === 'patch' ? { data: { name: 'Volée' } } : {}) });
      expect(foreign.status(), `${method} d'autrui`).toBe(404);
      expect(absent.status()).toBe(404);
      expect(await foreign.text()).toBe(await absent.text());
    }
    const stillThere = await request.get('/api/labels', { headers: { Authorization: `Bearer ${otherToken ?? ''}` } });
    expect(JSON.stringify(await stillThere.json())).toContain("Secret de l'autre");
    ownLabelIds.push(...((await (await request.get('/api/labels', { headers: authorization })).json()) as { items: { id: number }[] }).items.map((item) => item.id));
    expect(ownLabelIds).toHaveLength(2);
    expect(ownLabelIds).not.toContain(otherLabelBody.id);
    expect(countInTestDatabase(`task_label WHERE label_id IN (${ownLabelIds.join(',')})`)).toBe(1);

    // CA60, CA63 : filtre
    await page.getByRole('button', { name: 'En cours', exact: true }).click();
    await expect(page).toHaveURL('/taches?status=en_cours');
    await expect(page.locator('li.task')).toHaveCount(1);
    await page.getByRole('button', { name: 'Terminée', exact: true }).click();
    await expect(page.getByText('Aucune tâche avec ce statut.')).toBeVisible();
    await page.getByRole('button', { name: 'En cours', exact: true }).click();

    // CA66 : modification, retour à la liste filtrée
    await page.getByRole('link', { name: /^Modifier la tâche Réelle/ }).click();
    await page.getByLabel('Titre').fill('Réelle modifiée');
    await page.getByLabel('Statut').selectOption('terminee');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL('/taches?status=en_cours');
    await expect(page.getByText('Aucune tâche avec ce statut.')).toBeVisible();
    await page.getByRole('button', { name: 'Retirer le filtre' }).click();
    await expect(page.locator('li.task', { hasText: 'Réelle modifiée' })).toContainText('Terminée');

    // CA71, CA72 : tâche d'un autre utilisateur ou absente, même réponse 404 réelle
    await page.goto(`/taches/${otherId}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Tâche introuvable' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Secret de l\'autre');
    await page.goto('/taches/987654321');
    await expect(page.getByRole('heading', { level: 1, name: 'Tâche introuvable' })).toBeVisible();

    // CA69, CA70 : suppression avec confirmation
    await page.goto('/taches');
    await page.getByRole('button', { name: 'Supprimer la tâche Seconde tâche' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('« Seconde tâche »');
    await dialog.getByRole('button', { name: 'Annuler' }).click();
    await expect(page.locator('li.task')).toHaveCount(2);
    await page.getByRole('button', { name: 'Supprimer la tâche Seconde tâche' }).click();
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(page.getByText('Tâche supprimée.')).toBeVisible();
    await expect(page.locator('li.task')).toHaveCount(1);

    // CA56, CA57 : déconnexion, le jeton est réellement fermé côté API
    const stored = await page.evaluate(() => sessionStorage.getItem('pilote.session'));
    const session: unknown = stored === null ? null : JSON.parse(stored);
    const token = typeof session === 'object' && session !== null && 'token' in session ? String(session.token) : '';
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const closed = page.waitForResponse((response) => response.url().endsWith('/api/logout'));
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL('/connexion');
    // Essai 15 (ADR 007) : la déconnexion keepalive, entre deux origines et après préflight, répond 204 ; le jeton est ensuite refusé.
    const logout = await closed;
    expect(logout.status()).toBe(204);
    expect(logout.url()).toBe(`${API_ORIGIN}/api/logout`);
    expect(logout.headers()['access-control-allow-origin']).toBe(FRONTEND_ORIGIN);
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
    await expect(page.locator('li.task')).toHaveCount(0);
    const afterLogout = await request.get('/api/tasks', { headers: { Authorization: `Bearer ${token}` } });
    expect(afterLogout.status()).toBe(401);

    // Reconnexion : la tâche restante est toujours là
    await logInThroughForm(page, owner);
    await expect(page.locator('li.task')).toHaveCount(1);

    // CA73 à CA75 : suppression du compte, d'abord un mauvais mot de passe (403 réel)
    await page.getByRole('link', { name: 'Mon compte' }).click();

    // CA95, CA118 : export réel, le fichier contient le compte et sa tâche, ni mot de passe ni jeton
    const storedNow = await page.evaluate(() => sessionStorage.getItem('pilote.session'));
    const currentSession: unknown = storedNow === null ? null : JSON.parse(storedNow);
    const currentToken = typeof currentSession === 'object' && currentSession !== null && 'token' in currentSession ? String(currentSession.token) : '';
    expect(currentToken).toMatch(/^[0-9a-f]{64}$/);
    const exportCall = page.waitForRequest((request) => request.url().endsWith('/api/account/export'));
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Télécharger mes données' }).click()]);
    expect(download.suggestedFilename()).toBe('mes-donnees.json');
    expect(download.url()).not.toContain(currentToken);
    const sent = await exportCall;
    expect(sent.url()).not.toContain(currentToken);
    expect(new URL(sent.url()).search).toBe('');
    expect(sent.headers().authorization).toBe(`Bearer ${currentToken}`);
    const exported = readFileSync(await download.path(), 'utf8');
    const document: unknown = JSON.parse(exported);
    expect(document).toMatchObject({ account: { email: owner } });
    const exportedTasks = (document as { tasks: { title: string; status: string }[] }).tasks;
    expect(exportedTasks).toHaveLength(1);
    expect(exportedTasks[0]).toMatchObject({ title: 'Réelle modifiée', status: 'terminee' });
    // CA179 : toutes les étiquettes (même sans tâche) et celles de chaque tâche ; rien de l'autre compte
    const exportedLabels = (document as { labels: { id: number; name: string }[] }).labels;
    expect(exportedLabels.map((label) => label.name).sort()).toEqual(['TRAVAIL', 'Été ☀️']);
    expect((exportedTasks[0] as unknown as { labels: { name: string }[] }).labels.map((label) => label.name)).toEqual(['Été ☀️']);
    expect(exported).toContain('Été ☀️'); // UTF-8 conservé, jamais échappé
    expect(exported).not.toContain("Secret de l'autre");
    expect(exported).not.toContain('Secret de l\'autre');
    expect(exported).not.toContain(stranger);
    expect(exported).not.toContain(currentToken);
    expect(exported).not.toContain(PASSWORD);
    expect(exported).not.toMatch(/password|token/i);
    await expect(page.getByText('Le téléchargement de mes-donnees.json a commencé.')).toBeVisible();

    // Essai 8, CA118 : aucun cookie posé pendant tout le parcours
    expect(await page.context().cookies()).toEqual([]);

    await page.getByLabel('Votre mot de passe, pour confirmer').fill('un-mauvais-mot-de-passe');
    await page.getByRole('button', { name: 'Supprimer définitivement mon compte' }).click();
    await expect(page.locator('#password-error')).toHaveText('Mot de passe incorrect.');
    await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
    await page.getByLabel('Votre mot de passe, pour confirmer').fill(PASSWORD);
    await page.getByRole('button', { name: 'Supprimer définitivement mon compte' }).click();
    await expect(page).toHaveURL('/');
    // CA180 : plus aucune étiquette ni aucun lien du compte supprimé ; celles de l'autre compte restent
    expect(countInTestDatabase(`label WHERE id IN (${ownLabelIds.join(',')})`)).toBe(0);
    expect(countInTestDatabase(`task_label WHERE label_id IN (${ownLabelIds.join(',')})`)).toBe(0);
    expect(countInTestDatabase(`label WHERE id = ${otherLabelBody.id}`)).toBe(1);
    expect(countInTestDatabase(`task_label WHERE label_id = ${otherLabelBody.id}`)).toBe(1);
    await expect(page.getByRole('status')).toContainText('Votre compte a été supprimé');

    // Le compte n'existe plus
    await page.goto('/connexion');
    await page.getByLabel('Adresse e-mail').fill(owner);
    await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Identifiants incorrects.');
    expect(await page.context().cookies()).toEqual([]);

    // CA190, CA211 : bilan des appels du navigateur. Tous vers 8001, aucun vers 4173 ; le CORS est présent sur chacun,
    // y compris les 401, 403, 404 et 422 réels vus plus haut (CA196).
    expect(pageApiCalls.length).toBeGreaterThan(20);
    expect([...new Set(pageApiCalls.map((call) => call.split(' ')[1]))]).toEqual([API_ORIGIN]);
    expect(pageApiCalls.filter((call) => call.endsWith(FRONTEND_ORIGIN))).toEqual([]);
    expect(pageApiCalls).toContain(`POST ${API_ORIGIN}`);
    expect(pageApiCalls).toContain(`PATCH ${API_ORIGIN}`);
    expect(pageApiCalls).toContain(`DELETE ${API_ORIGIN}`);
    expect(pageApiResponses.length).toBeGreaterThan(20);
    for (const received of pageApiResponses) {
      expect(received.allowOrigin, received.url).toBe(FRONTEND_ORIGIN);
      expect(received.vary ?? '', received.url).toMatch(/Origin/i);
    }
    await request.dispose();
  });

  test('CA195 : l\'API réelle ne répond aucun Access-Control-Allow-* à une origine non autorisée, et reste en 401 sans jeton', async ({ playwright }) => {
    const request = await playwright.request.newContext({ baseURL: API_ORIGIN });
    for (const origin of ['http://localhost:4173', 'http://127.0.0.1:5173', 'null']) {
      const call = await request.get('/api/tasks', { headers: { Origin: origin } });
      expect(call.status(), origin).toBe(401);
      expect(Object.keys(call.headers()).filter((name) => name.startsWith('access-control-allow-')), origin).toEqual([]);
      const preflight = await request.fetch('/api/tasks', {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
      });
      expect(Object.keys(preflight.headers()).filter((name) => name.startsWith('access-control-allow-')), `préflight ${origin}`).toEqual([]);
    }
    const allowed = await request.fetch('/api/tasks', {
      method: 'OPTIONS',
      headers: { Origin: FRONTEND_ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type' },
    });
    expect(allowed.status()).toBeLessThan(300); // sans jeton : pas de 401 pour un préflight (CA194)
    expect(allowed.headers()['access-control-allow-origin']).toBe(FRONTEND_ORIGIN);
    expect(allowed.headers()['access-control-allow-credentials']).toBeUndefined();
    await request.dispose();
  });

  test('essai 4 (ADR 004) : le serveur de l\'API est en environnement test (/_error/500 répond 404)', async ({ playwright }) => {
    const request = await playwright.request.newContext({ baseURL: API_ORIGIN });
    expect((await request.get('/_error/500')).status()).toBe(404);
    expect((await request.get('/connexion')).status()).toBe(404); // CA206 : le backend ne sert plus de page
    await request.dispose();
  });

});
