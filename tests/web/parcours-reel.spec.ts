// Parcours avec la vraie API et la base pilote_test (ADR 004) : vérifie que la simulation suit le contrat.
// Le serveur tourne en environnement test (global-setup.ts refuse sinon). Aucune donnée de la base de développement.

import type { APIRequestContext, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { expect, withDiagnostics as test } from './support';

const PASSWORD = 'mot-de-passe-reel-1';

function uniqueEmail(label: string): string {
  return `qa-${label}-${Date.now()}-${randomBytes(3).toString('hex')}@example.com`;
}

/** Les limites d'inscription (5 par heure) sont comptées dans le cache : on les remet à zéro avant le parcours. */
function clearRateLimiters(): void {
  execFileSync('php', ['bin/console', 'cache:pool:clear', 'cache.rate_limiter', '--env=test'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 60_000,
  });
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
    const request = await playwright.request.newContext({ baseURL: 'http://127.0.0.1:8001' });
    await removeAccount(request, owner);
    await removeAccount(request, stranger);
    await request.dispose();
  });

  test('inscription, connexion, tâches, déconnexion, reconnexion et suppression du compte', async ({ page, request }) => {
    test.setTimeout(120_000);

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
    const otherId = typeof otherBody === 'object' && otherBody !== null && 'id' in otherBody ? Number(otherBody.id) : 0;
    expect(otherId).toBeGreaterThan(0);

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
    expect((await closed).status()).toBe(204);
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
    await expect(page.getByRole('status')).toContainText('Votre compte a été supprimé');

    // Le compte n'existe plus
    await page.goto('/connexion');
    await page.getByLabel('Adresse e-mail').fill(owner);
    await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Identifiants incorrects.');
    expect(await page.context().cookies()).toEqual([]);
  });
});
