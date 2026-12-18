// Étiquettes (spécification 006, ADR 006, tâche 13) : CA167 à CA178. L'API est simulée (support.ts) ;
// le vrai serveur est dans parcours-reel.spec.ts. Une requête /api/ non prévue fait échouer le test.

import type { Locator, Page } from '@playwright/test';
import { ALICE, BOB, expect, LABEL_EXISTS, LABEL_MAX, problem, signInAs, test, UNKNOWN_LABEL, type FakeApi, type FakeLabel } from './support';

const LABELS = /^\/api\/labels$/;
const LABEL_ONE = /^\/api\/labels\/\d+$/;
const TASKS = /^\/api\/tasks$/;
const TASK_ONE = /^\/api\/tasks\/\d+$/;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function labelRow(page: Page, name: string): Locator {
  return page.locator('li.label-item').filter({ has: page.locator('.label-name', { hasText: new RegExp(`^${escapeRegExp(name)}$`) }) });
}

function taskRow(page: Page, title: string): Locator {
  return page.locator('li.task', { has: page.getByRole('heading', { level: 3, name: title, exact: true }) });
}

async function focusedText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const active = document.activeElement;
    return active === null ? '' : `${active.tagName.toLowerCase()}|${active.getAttribute('aria-label') ?? active.textContent ?? ''}`;
  });
}

function manyLabels(api: FakeApi, count: number, owner: string = ALICE): FakeLabel[] {
  return Array.from({ length: count }, (_, index) => api.addLabel(owner, `Étiquette ${String(index + 1).padStart(2, '0')}`));
}

async function createLabelOnScreen(page: Page, name: string): Promise<void> {
  await page.locator('#label-name').fill(name);
  await page.getByRole('button', { name: "Créer l'étiquette" }).click();
}

// --- Écran « Étiquettes » (CA167 à CA170, CA176) ---

test.describe('Écran Étiquettes : accès et liste (CA167)', () => {
  test('CA167 : le lien « Étiquettes » de la navigation ouvre l\'écran, avec nom et nombre de tâches, par ordre alphabétique', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'travail');
    const ete = api.addLabel(ALICE, 'Été');
    const zebre = api.addLabel(ALICE, 'Zèbre');
    api.addLabel(BOB, 'Secret de Bob');
    const [first, second, third] = api.addTasks(ALICE, 3);
    api.attach(first ?? api.addTask(ALICE), travail, ete);
    api.attach(second ?? api.addTask(ALICE), travail);
    api.attach(third ?? api.addTask(ALICE), travail);
    await signInAs(page, api, ALICE, '/taches');

    await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Étiquettes' }).click();

    await expect(page).toHaveURL('/etiquettes');
    await expect(page.getByRole('heading', { level: 1, name: 'Étiquettes' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Étiquettes' })).toHaveAttribute('aria-current', 'page');
    const rows = page.locator('li.label-item');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('Été');
    await expect(rows.nth(0)).toContainText('1 tâche');
    await expect(rows.nth(1)).toContainText('travail');
    await expect(rows.nth(1)).toContainText('3 tâches');
    await expect(rows.nth(2)).toContainText(zebre.name);
    await expect(rows.nth(2)).toContainText('0 tâche');
    await expect(page.locator('body')).not.toContainText('Secret de Bob');
    expect(api.callsTo('GET', LABELS)[0]?.token).not.toBeNull();
  });

  test('CA167 : un visiteur non connecté est dirigé vers la connexion, sans appel à l\'API des étiquettes', async ({ page, api }) => {
    await page.goto('/etiquettes');
    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
    expect(api.callsTo('GET', LABELS)).toHaveLength(0);
  });

  test('CA167 : sans étiquette, message « aucune étiquette » et formulaire de création', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/etiquettes');
    await expect(page.getByText("Vous n'avez encore aucune étiquette.")).toBeVisible();
    await expect(page.locator('li.label-item')).toHaveCount(0);
    await expect(page.locator('#label-name')).toBeVisible();
    await expect(page.getByRole('button', { name: "Créer l'étiquette" })).toBeEnabled();
  });

  test('Question 10 : le texte d\'aide demande de ne pas saisir de donnée sensible ni de nom de tiers, avec un lien vers la page des données', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/etiquettes');
    const note = page.locator('.privacy-note');
    await expect(note).toContainText('données sensibles');
    await expect(note).toContainText("le nom d'une personne");
    await note.getByRole('link', { name: 'Données personnelles' }).click();
    await expect(page).toHaveURL('/donnees-personnelles');
  });

  test('CA172, CA136 : un nom avec HTML, emoji et accents s\'affiche tel quel, sans interprétation', async ({ page, api }) => {
    api.addLabel(ALICE, '<b>x</b>');
    api.addLabel(ALICE, 'Été ☀️');
    await signInAs(page, api, ALICE, '/etiquettes');
    await expect(page.locator('.label-name', { hasText: /^<b>x<\/b>$/ })).toBeVisible();
    await expect(page.locator('.label-name', { hasText: /^Été ☀️$/ })).toBeVisible();
    await expect(page.locator('li.label-item b')).toHaveCount(0);
  });

  test('CA176 : échec du chargement (500), message sans détail technique, puis « Réessayer » relit la liste', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/connexion');
    api.respondOnce('GET', LABELS, { status: 500, contentType: 'application/problem+json', body: { detail: 'trace interne' } });
    await page.goto('/etiquettes');
    await expect(page.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
    await expect(page.locator('body')).not.toContainText('trace interne');
    await page.getByRole('button', { name: 'Réessayer' }).click();
    await expect(labelRow(page, 'Travail')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('CA176 : session expirée (401) à l\'ouverture, retour à la connexion', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches');
    api.revokeAllTokens();
    await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Étiquettes' }).click();
    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('status')).toHaveText('Votre session a expiré. Reconnectez-vous pour continuer.');
  });
});

test.describe('Écran Étiquettes : création (CA168)', () => {
  test('CA131, CA168 : une création réussie ajoute l\'étiquette sans recharger la page, vide le champ et y remet le focus', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/etiquettes');
    await page.evaluate(() => Reflect.set(window, '__same_page', true));

    await createLabelOnScreen(page, '  Maison   et   jardin ');

    await expect(labelRow(page, 'Maison et jardin')).toBeVisible();
    await expect(labelRow(page, 'Maison et jardin')).toContainText('0 tâche');
    await expect(page.getByText('Étiquette « Maison et jardin » créée.')).toBeVisible();
    await expect(page.locator('#label-name')).toHaveValue('');
    await expect(page.locator('#label-name')).toBeFocused();
    expect(await page.evaluate(() => Reflect.get(window, '__same_page'))).toBe(true);
    expect(api.labels.map((label) => label.name)).toEqual(['Maison et jardin']);
    expect(api.callsTo('POST', LABELS)[0]?.body).toEqual({ name: '  Maison   et   jardin ' });
  });

  test('CA168 : nom vide (422), message de l\'API près du champ, champ relié et annoncé, rien créé', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/etiquettes');
    await createLabelOnScreen(page, '   ');
    await expect(page.locator('#label-name-error')).toHaveText('Le nom ne doit pas être vide.');
    await expect(page.locator('#label-name-error')).toHaveAttribute('role', 'alert');
    await expect(page.locator('#label-name')).toHaveAttribute('aria-invalid', 'true');
    expect(await page.locator('#label-name').getAttribute('aria-describedby')).toContain('label-name-error');
    await expect(page.locator('#label-name')).toBeFocused();
    await expect(page.locator('#label-name')).toHaveValue('   ');
    expect(api.labels).toEqual([]);
  });

  test('CA168 : 31 caractères refusés (saisie conservée), 30 acceptés, 1 accepté', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/etiquettes');
    await createLabelOnScreen(page, 'a'.repeat(31));
    await expect(page.locator('#label-name-error')).toHaveText('Le nom ne doit pas dépasser 30 caractères.');
    await expect(page.locator('#label-name')).toHaveValue('a'.repeat(31));
    await createLabelOnScreen(page, 'b'.repeat(30));
    await expect(labelRow(page, 'b'.repeat(30))).toBeVisible();
    await expect(page.locator('#label-name-error')).toHaveCount(0);
    await createLabelOnScreen(page, 'c');
    await expect(labelRow(page, 'c')).toBeVisible();
    expect(api.labels).toHaveLength(2);
  });

  test('CA168, CA137 : un doublon (409, casse ou accents) affiche « existe déjà » près du champ, saisie conservée, rien créé', async ({ page, api }) => {
    api.addLabel(ALICE, 'Café');
    await signInAs(page, api, ALICE, '/etiquettes');
    await createLabelOnScreen(page, 'CAFE');
    await expect(page.locator('#label-name-error')).toHaveText(LABEL_EXISTS);
    await expect(page.locator('#label-name')).toHaveValue('CAFE');
    await expect(page.locator('#label-name')).toBeFocused();
    await expect(page.locator('li.label-item')).toHaveCount(1);
    expect(api.labels).toHaveLength(1);
    // Un nom différent, ensuite : l'erreur disparaît et la création réussit.
    await page.locator('#label-name').fill('Thé');
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(labelRow(page, 'Thé')).toBeVisible();
    await expect(page.locator('#label-name-error')).toHaveCount(0);
  });

  test('CA168, CA139 : à 50 étiquettes, le message de maximum s\'affiche et la 51e est refusée (409) près du champ', async ({ page, api }) => {
    manyLabels(api, 50);
    await signInAs(page, api, ALICE, '/etiquettes');
    await expect(page.locator('li.label-item')).toHaveCount(50);
    await expect(page.getByText('Vous avez atteint le maximum de 50 étiquettes. Supprimez-en une pour en créer une autre.')).toBeVisible();
    await createLabelOnScreen(page, 'Une de trop');
    await expect(page.locator('#label-name-error')).toHaveText(LABEL_MAX);
    await expect(page.locator('#label-name')).toHaveValue('Une de trop');
    expect(api.labels).toHaveLength(50);
    // Après suppression d'une étiquette, la création réussit.
    await page.getByRole('button', { name: "Supprimer l'étiquette Étiquette 01" }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(page.locator('li.label-item')).toHaveCount(49);
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(labelRow(page, 'Une de trop')).toBeVisible();
    expect(api.labels).toHaveLength(50);
  });

  test('CA168 : « maximum atteint » passe avant « existe déjà » quand la demande est les deux', async ({ page, api }) => {
    manyLabels(api, 50);
    await signInAs(page, api, ALICE, '/etiquettes');
    await createLabelOnScreen(page, 'étiquette 01');
    await expect(page.locator('#label-name-error')).toHaveText(LABEL_MAX);
  });

  test('CA168 : pendant l\'envoi le bouton est inactif, un clic et Entrée répétés ne créent qu\'une étiquette', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/etiquettes');
    const hold = api.hold('POST', LABELS);
    await page.locator('#label-name').fill('Une seule');
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    const busy = page.getByRole('button', { name: 'Création…' });
    await expect(busy).toBeDisabled();
    await page.locator('#label-name').press('Enter');
    await page.locator('#label-name').press('Enter');
    expect(api.callsTo('POST', LABELS)).toHaveLength(1);
    hold.release();
    await expect(labelRow(page, 'Une seule')).toBeVisible();
    expect(api.labels).toHaveLength(1);
    await expect(page.getByRole('button', { name: "Créer l'étiquette" })).toBeEnabled();
  });

  test('CA176 : 500, coupure réseau, 429 et session expirée à la création, messages sans détail, saisie conservée', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/etiquettes');
    api.respondOnce('POST', LABELS, { status: 500, contentType: 'application/problem+json', body: { detail: 'trace interne' } });
    await createLabelOnScreen(page, 'Fragile');
    await expect(page.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
    await expect(page.locator('body')).not.toContainText('trace interne');
    await expect(page.locator('#label-name')).toHaveValue('Fragile');

    api.respondOnce('POST', LABELS, 'abort');
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(page.getByRole('alert')).toHaveText('Service injoignable, réessayez.');
    await expect(page.locator('#label-name')).toHaveValue('Fragile');

    api.respondOnce('POST', LABELS, problem(429, 'Trop de tentatives.', undefined, { 'Retry-After': '120' }));
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(page.getByRole('alert')).toHaveText('Trop de tentatives. Réessayez dans 2 minutes.');
    await expect(page.locator('#label-name')).toHaveValue('Fragile');
    expect(api.labels).toEqual([]);

    api.revokeAllTokens();
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('status')).toHaveText('Votre session a expiré. Reconnectez-vous pour continuer.');
    await expect(page.locator('body')).not.toContainText('Fragile');
  });
});

test.describe('Écran Étiquettes : relectures (CA176)', () => {
  test('CA176 : une création pendant le premier chargement dont la relecture échoue ne laisse pas « Chargement » : erreur et « Réessayer »', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/connexion');
    let reads = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    api.rule('GET', LABELS, async () => {
      reads += 1;
      if (reads === 1) {
        await gate; // le premier chargement reste en attente
        return undefined;
      }
      return reads === 2 ? { status: 500 } : undefined;
    });
    await page.goto('/etiquettes');
    await expect(page.getByText('Chargement des étiquettes…')).toBeVisible();
    await createLabelOnScreen(page, 'Pendant le chargement');
    await expect(page.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
    await expect(page.getByText('Chargement des étiquettes…')).toHaveCount(0);
    release();
    await page.getByRole('button', { name: 'Réessayer' }).click();
    await expect(labelRow(page, 'Pendant le chargement')).toBeVisible();
  });

  test('CA176 : un 404 dont la relecture discrète échoue ne dit pas « La liste a été actualisée » ; elle le dit si la relecture réussit', async ({ page, api }) => {
    const gone = api.addLabel(ALICE, 'Disparue');
    api.addLabel(ALICE, 'Restante');
    await signInAs(page, api, ALICE, '/etiquettes');
    await page.getByRole('button', { name: "Renommer l'étiquette Disparue" }).click();
    api.removeLabel(gone.id);
    api.respondOnce('GET', LABELS, { status: 500 });
    const reads = api.callsTo('GET', LABELS).length;
    await page.getByLabel("Nouveau nom de l'étiquette « Disparue »").fill('Nouvelle');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Étiquette introuvable.', { exact: true })).toBeVisible();
    await expect.poll(() => api.callsTo('GET', LABELS).length).toBe(reads + 1);
    await expect(page.getByText('La liste a été actualisée')).toHaveCount(0);
    await expect(page.getByText('Chargement des étiquettes…')).toHaveCount(0);
  });
});

test.describe('Écran Étiquettes : renommage (CA169)', () => {
  test('CA169, CA140 : renommer au clavier, le nom change, le focus revient sur « Renommer », les tâches gardent l\'étiquette', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    api.attach(api.addTask(ALICE, { title: 'Rapport' }), travail);
    await signInAs(page, api, ALICE, '/etiquettes');

    await page.getByRole('button', { name: "Renommer l'étiquette Travail" }).focus();
    await page.keyboard.press('Enter');
    const input = page.getByLabel("Nouveau nom de l'étiquette « Travail »");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Travail');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Bureau');
    await page.keyboard.press('Enter');

    await expect(labelRow(page, 'Bureau')).toBeVisible();
    await expect(labelRow(page, 'Bureau')).toContainText('1 tâche');
    await expect(page.getByText('Étiquette renommée en « Bureau ».')).toBeVisible();
    await expect(page.getByRole('button', { name: "Renommer l'étiquette Bureau" })).toBeFocused();
    expect(api.callsTo('PATCH', LABEL_ONE)[0]?.body).toEqual({ name: 'Bureau' });
    expect(api.labels[0]).toMatchObject({ id: travail.id, name: 'Bureau' });
  });

  test('CA169 : Annuler et Échap rétablissent l\'ancien nom, rien n\'est envoyé, le focus revient sur « Renommer »', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/etiquettes');

    await page.getByRole('button', { name: "Renommer l'étiquette Travail" }).click();
    await page.getByLabel("Nouveau nom de l'étiquette « Travail »").fill('Brouillon');
    await page.getByRole('button', { name: 'Annuler' }).click();
    await expect(labelRow(page, 'Travail')).toBeVisible();
    await expect(page.getByRole('button', { name: "Renommer l'étiquette Travail" })).toBeFocused();

    await page.getByRole('button', { name: "Renommer l'étiquette Travail" }).click();
    const input = page.getByLabel("Nouveau nom de l'étiquette « Travail »");
    await expect(input).toHaveValue('Travail'); // le brouillon précédent n'est pas gardé
    await input.fill('Autre brouillon');
    await page.keyboard.press('Escape');
    await expect(labelRow(page, 'Travail')).toBeVisible();
    await expect(page.getByRole('button', { name: "Renommer l'étiquette Travail" })).toBeFocused();
    expect(api.callsTo('PATCH', LABEL_ONE)).toHaveLength(0);
  });

  test('CA169, CA141 : doublon (409) près du champ, saisie conservée ; changer la casse seule réussit', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    api.addLabel(ALICE, 'Maison');
    await signInAs(page, api, ALICE, '/etiquettes');

    await page.getByRole('button', { name: "Renommer l'étiquette Maison" }).click();
    const input = page.getByLabel("Nouveau nom de l'étiquette « Maison »");
    await input.fill('travail');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    const error = page.locator('[id^="rename-"][id$="-error"]');
    await expect(error).toHaveText(LABEL_EXISTS);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveValue('travail');
    await expect(input).toBeFocused();
    expect(api.labels.map((label) => label.name).sort()).toEqual(['Maison', 'Travail']);

    await input.fill('MAISON');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(labelRow(page, 'MAISON')).toBeVisible();
  });

  test('CA169, CA142 : nom invalide (422) près du champ, l\'étiquette reste inchangée ; Échap rétablit le nom', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/etiquettes');
    await page.getByRole('button', { name: "Renommer l'étiquette Travail" }).click();
    const input = page.getByLabel("Nouveau nom de l'étiquette « Travail »");
    await input.fill('x'.repeat(31));
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('[id^="rename-"][id$="-error"]')).toHaveText('Le nom ne doit pas dépasser 30 caractères.');
    expect(api.labels[0]?.name).toBe('Travail');
    await page.keyboard.press('Escape');
    await expect(labelRow(page, 'Travail')).toBeVisible();
  });

  test('CA169 : pendant l\'envoi, « Enregistrer » et « Annuler » sont inactifs et une seule requête part', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/etiquettes');
    await page.getByRole('button', { name: "Renommer l'étiquette Travail" }).click();
    const hold = api.hold('PATCH', LABEL_ONE);
    await page.getByLabel("Nouveau nom de l'étiquette « Travail »").fill('Bureau');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('button', { name: 'Enregistrement…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Annuler' })).toBeDisabled();
    await page.keyboard.press('Enter');
    expect(api.callsTo('PATCH', LABEL_ONE)).toHaveLength(1);
    hold.release();
    await expect(labelRow(page, 'Bureau')).toBeVisible();
  });

  test('CA176 : renommer une étiquette disparue (404), « Étiquette introuvable », liste relue', async ({ page, api }) => {
    const gone = api.addLabel(ALICE, 'Disparue');
    api.addLabel(ALICE, 'Restante');
    await signInAs(page, api, ALICE, '/etiquettes');
    await page.getByRole('button', { name: "Renommer l'étiquette Disparue" }).click();
    api.removeLabel(gone.id);
    await page.getByLabel("Nouveau nom de l'étiquette « Disparue »").fill('Nouvelle');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Étiquette introuvable. La liste a été actualisée.')).toBeVisible();
    await expect(page.locator('li.label-item')).toHaveCount(1);
    await expect(labelRow(page, 'Restante')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Disparue');
  });

  test('CA176, CA165 : une étiquette devenue celle d\'un autre compte donne le même message que l\'étiquette inexistante', async ({ page, api }) => {
    api.addLabel(ALICE, 'Restante');
    const mine = api.addLabel(ALICE, 'Mienne');
    await signInAs(page, api, ALICE, '/etiquettes');
    await page.getByRole('button', { name: "Renommer l'étiquette Mienne" }).click();
    mine.owner = BOB; // pour la simulation, l'étiquette appartient maintenant à un autre compte
    await page.getByLabel("Nouveau nom de l'étiquette « Mienne »").fill('Volée');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Étiquette introuvable. La liste a été actualisée.')).toBeVisible();
    expect(mine.name).toBe('Mienne');
    await expect(page.locator('li.label-item')).toHaveCount(1);
    await expect(page.locator('body')).not.toContainText('Bob');
  });
});

test.describe('Écran Étiquettes : suppression (CA170)', () => {
  test('CA170 : la confirmation cite le nom et le nombre de tâches conservées ; rien n\'est supprimé avant confirmation', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    for (const task of api.addTasks(ALICE, 3)) {
      api.attach(task, travail);
    }
    await signInAs(page, api, ALICE, '/etiquettes');

    await page.getByRole('button', { name: "Supprimer l'étiquette Travail" }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Supprimer l'étiquette « Travail » ?");
    await expect(dialog).toContainText('Elle est attachée à 3 tâches, qui seront conservées sans cette étiquette.');
    expect(api.callsTo('DELETE', LABEL_ONE)).toHaveLength(0);
    expect(api.labels).toHaveLength(1);

    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(page.getByText('Étiquette « Travail » supprimée.')).toBeVisible();
    await expect(page.locator('li.label-item')).toHaveCount(0);
    await expect(page.getByText("Vous n'avez encore aucune étiquette.")).toBeVisible();
    expect(api.tasks).toHaveLength(3);
    expect(api.tasks.every((task) => task.labelIds.length === 0)).toBe(true);
    expect(api.callsTo('DELETE', LABEL_ONE)).toHaveLength(1);
  });

  test('CA170 : une seule tâche (singulier) et aucune tâche', async ({ page, api }) => {
    const un = api.addLabel(ALICE, 'Une');
    api.addLabel(ALICE, 'Zéro');
    api.attach(api.addTask(ALICE), un);
    await signInAs(page, api, ALICE, '/etiquettes');
    await page.getByRole('button', { name: "Supprimer l'étiquette Une" }).click();
    await expect(page.getByRole('dialog')).toContainText('Elle est attachée à 1 tâche, qui sera conservée sans cette étiquette.');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: "Supprimer l'étiquette Zéro" }).click();
    await expect(page.getByRole('dialog')).toContainText("Elle n'est attachée à aucune tâche.");
  });

  test('CA170 : Annuler et Échap ne suppriment rien et le focus revient sur le bouton d\'origine', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/etiquettes');
    const origin = page.getByRole('button', { name: "Supprimer l'étiquette Travail" });

    await origin.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(origin).toBeFocused();

    await origin.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(origin).toBeFocused();
    expect(api.callsTo('DELETE', LABEL_ONE)).toHaveLength(0);
    expect(api.labels).toHaveLength(1);
  });

  test('CA176 : supprimer une étiquette disparue (404), « Étiquette introuvable », liste relue, focus sur « Mes étiquettes »', async ({ page, api }) => {
    const gone = api.addLabel(ALICE, 'Disparue');
    api.addLabel(ALICE, 'Restante');
    await signInAs(page, api, ALICE, '/etiquettes');
    await page.getByRole('button', { name: "Supprimer l'étiquette Disparue" }).click();
    api.removeLabel(gone.id);
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(page.getByText('Étiquette introuvable. La liste a été actualisée.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('li.label-item')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 2, name: 'Mes étiquettes' })).toBeFocused();
  });

  test('CA176 : 500 pendant la suppression, erreur dans la confirmation sans détail, rien supprimé, on peut réessayer', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/etiquettes');
    api.respondOnce('DELETE', LABEL_ONE, { status: 500, contentType: 'application/problem+json', body: { detail: 'trace interne' } });
    await page.getByRole('button', { name: "Supprimer l'étiquette Travail" }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
    await expect(dialog).not.toContainText('trace interne');
    expect(api.labels).toHaveLength(1);
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(page.locator('li.label-item')).toHaveCount(0);
  });

  test('CA170 : pendant l\'envoi, boutons inactifs et une seule requête DELETE', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/etiquettes');
    const hold = api.hold('DELETE', LABEL_ONE);
    await page.getByRole('button', { name: "Supprimer l'étiquette Travail" }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Suppression…' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Annuler' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    expect(api.callsTo('DELETE', LABEL_ONE)).toHaveLength(1);
    hold.release();
    await expect(page.locator('li.label-item')).toHaveCount(0);
  });
});

// --- Sélecteur dans le formulaire de tâche (CA171) ---

test.describe('Sélecteur d\'étiquettes dans le formulaire de tâche (CA171)', () => {
  test('CA171, CA147 : création avec deux étiquettes cochées, légende visible, labelIds envoyé, étiquettes en texte dans la liste', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const maison = api.addLabel(ALICE, 'Maison');
    api.addLabel(ALICE, 'Loisirs');
    api.addLabel(BOB, 'Secret de Bob');
    await signInAs(page, api, ALICE, '/taches/nouvelle');

    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group).toBeVisible();
    await expect(group.locator('legend')).toBeVisible();
    await expect(group.getByRole('checkbox')).toHaveCount(3);
    await expect(group.getByRole('checkbox', { name: 'Travail' })).not.toBeChecked();
    await expect(page.locator('body')).not.toContainText('Secret de Bob');
    await expect(group).toContainText('10 étiquettes au plus'); // le maximum est dit avant l'envoi

    await page.getByLabel('Titre').fill('Avec étiquettes');
    await group.getByRole('checkbox', { name: 'Travail' }).check();
    await group.getByRole('checkbox', { name: 'Maison' }).check();
    await page.getByRole('button', { name: 'Créer la tâche' }).click();

    await expect(page).toHaveURL('/taches');
    expect(api.callsTo('POST', TASKS)[0]?.body).toMatchObject({ labelIds: [travail.id, maison.id] });
    const row = taskRow(page, 'Avec étiquettes');
    await expect(row.locator('.label-tags li')).toHaveText(['Maison', 'Travail']); // ordre alphabétique de l'API
  });

  test('CA171 : en modification, les étiquettes attachées sont cochées ; décocher remplace et tout décocher détache', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const maison = api.addLabel(ALICE, 'Maison');
    const task = api.addTask(ALICE, { title: 'Étiquetée' });
    api.attach(task, travail, maison);
    await signInAs(page, api, ALICE, `/taches/${task.id}`);

    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group.getByRole('checkbox', { name: 'Travail' })).toBeChecked();
    await expect(group.getByRole('checkbox', { name: 'Maison' })).toBeChecked();
    await group.getByRole('checkbox', { name: 'Travail' }).uncheck();
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL('/taches');
    expect(api.callsTo('PATCH', TASK_ONE)[0]?.body).toMatchObject({ labelIds: [maison.id] });
    expect(task.labelIds).toEqual([maison.id]);

    await page.getByRole('link', { name: 'Modifier la tâche Étiquetée' }).click();
    await page.getByRole('group', { name: 'Étiquettes (10 au plus)' }).getByRole('checkbox', { name: 'Maison' }).uncheck();
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL('/taches');
    expect(api.callsTo('PATCH', TASK_ONE)[1]?.body).toMatchObject({ labelIds: [] });
    expect(task.labelIds).toEqual([]);
    expect(api.labels).toHaveLength(2); // CA149 : les étiquettes restent dans la liste du compte
    await expect(taskRow(page, 'Étiquetée').locator('.label-tags')).toHaveCount(0);
  });

  test('CA171 : sans étiquette, un message renvoie vers l\'écran « Étiquettes »', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group).toContainText("Vous n'avez encore aucune étiquette.");
    await expect(group.getByRole('checkbox')).toHaveCount(0);
    await group.getByRole('link', { name: 'Créer des étiquettes' }).click();
    await expect(page).toHaveURL('/etiquettes');
    await expect(page.getByRole('heading', { level: 1, name: 'Étiquettes' })).toBeVisible();
  });

  test('CA171 : la sélection est conservée après une erreur du titre et après une erreur de l\'API', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    api.addLabel(ALICE, 'Maison');
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await group.getByRole('checkbox', { name: 'Travail' }).check();

    await page.getByRole('button', { name: 'Créer la tâche' }).click(); // titre vide : refusé avant envoi
    await expect(page.locator('#title-error')).toBeVisible();
    await expect(group.getByRole('checkbox', { name: 'Travail' })).toBeChecked();
    expect(api.callsTo('POST', TASKS)).toHaveLength(0);

    await page.getByLabel('Titre').fill('x'.repeat(121));
    await page.getByRole('button', { name: 'Créer la tâche' }).click(); // refusé par l'API
    await expect(page.locator('#title-error')).toHaveText('Le titre ne doit pas dépasser 120 caractères.');
    await expect(group.getByRole('checkbox', { name: 'Travail' })).toBeChecked();
    await expect(group.getByRole('checkbox', { name: 'Maison' })).not.toBeChecked();
    expect(api.tasks).toHaveLength(0);

    await page.getByLabel('Titre').fill('Corrigé');
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page).toHaveURL('/taches');
    expect(api.callsTo('POST', TASKS).at(-1)?.body).toMatchObject({ labelIds: [travail.id] });
  });

  test('CA171, CA177 : une erreur labelIds de l\'API s\'affiche près du groupe, reliée et annoncée, sélection gardée', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    await page.getByLabel('Titre').fill('Tâche');
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await group.getByRole('checkbox', { name: 'Travail' }).check();
    api.respondOnce('POST', TASKS, problem(422, 'Les données envoyées sont invalides.', [{ propertyPath: 'labelIds', title: UNKNOWN_LABEL }]));
    await page.getByRole('button', { name: 'Créer la tâche' }).click();

    const error = group.locator('#label-picker-error');
    await expect(error).toHaveText(UNKNOWN_LABEL);
    await expect(error).toHaveAttribute('role', 'alert');
    expect(await group.getAttribute('aria-describedby')).toContain('label-picker-error');
    await expect(group.getByRole('checkbox', { name: 'Travail' })).toBeChecked();
    await expect(group.getByRole('checkbox', { name: 'Travail' })).toHaveAttribute('aria-invalid', 'true');
    expect(api.tasks).toHaveLength(0);
  });

  test('CA171, CA152 : plus de 10 cases cochées, le texte du maximum s\'affiche et rien n\'est envoyé', async ({ page, api }) => {
    manyLabels(api, 11);
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    await page.getByLabel('Titre').fill('Trop');
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    for (let index = 1; index <= 11; index += 1) {
      await group.getByRole('checkbox', { name: `Étiquette ${String(index).padStart(2, '0')}` }).check();
    }
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(group.locator('#label-picker-error')).toHaveText('Une tâche porte 10 étiquettes au plus.');
    expect(api.callsTo('POST', TASKS)).toHaveLength(0);
    await group.getByRole('checkbox', { name: 'Étiquette 11' }).uncheck();
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page).toHaveURL('/taches');
    const body = api.callsTo('POST', TASKS)[0]?.body as { labelIds: number[] };
    expect(body.labelIds).toHaveLength(10);
  });

  test('CA171 : exactement 10 cases cochées sont envoyées', async ({ page, api }) => {
    manyLabels(api, 10);
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    await page.getByLabel('Titre').fill('Dix');
    for (const checkbox of await page.getByRole('group', { name: 'Étiquettes (10 au plus)' }).getByRole('checkbox').all()) {
      await checkbox.check();
    }
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page).toHaveURL('/taches');
    expect(api.tasks[0]?.labelIds).toHaveLength(10);
  });

  test('CA171 : si la liste n\'a pas pu être chargée, labelIds n\'est pas envoyé et les étiquettes de la tâche restent', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const task = api.addTask(ALICE, { title: 'Garde ses étiquettes' });
    api.attach(task, travail);
    await signInAs(page, api, ALICE, '/taches');
    api.rule('GET', LABELS, () => ({ status: 500, contentType: 'application/problem+json', body: { detail: 'trace interne' } }));
    await page.getByRole('link', { name: 'Modifier la tâche Garde ses étiquettes' }).click();

    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group).toContainText("Les étiquettes n'ont pas pu être chargées.");
    await expect(group).toContainText('les étiquettes de la tâche ne seront pas modifiées');
    await expect(group.getByRole('checkbox')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('trace interne');
    await page.getByLabel('Titre').fill('Titre modifié');
    await page.getByRole('button', { name: 'Enregistrer' }).click();

    await expect(page).toHaveURL('/taches');
    const [call] = api.callsTo('PATCH', TASK_ONE);
    expect(call?.body).toMatchObject({ title: 'Titre modifié' });
    expect(Object.keys(call?.body as object)).not.toContain('labelIds');
    expect(task.labelIds).toEqual([travail.id]);
    expect(task.title).toBe('Titre modifié');
  });

  test('CA171 : « Réessayer » recharge la liste, puis labelIds est envoyé de nouveau', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const task = api.addTask(ALICE, { title: 'Reprise' });
    api.attach(task, travail);
    await signInAs(page, api, ALICE, '/taches');
    api.respondOnce('GET', LABELS, { status: 500 }); // la lecture du formulaire échoue une fois
    await page.getByRole('link', { name: 'Modifier la tâche Reprise' }).click();
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group).toContainText("Les étiquettes n'ont pas pu être chargées.");
    await group.getByRole('button', { name: 'Réessayer' }).click();
    await expect(group.getByRole('checkbox', { name: 'Travail' })).toBeVisible();
    await group.getByRole('checkbox', { name: 'Travail' }).uncheck();
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL('/taches');
    expect(api.callsTo('PATCH', TASK_ONE)[0]?.body).toMatchObject({ labelIds: [] });
    expect(task.labelIds).toEqual([]);
  });

  test('CA171 : étiquette attachée puis supprimée, liste en 500, « Réessayer » : elle est retirée, dite, et l\'enregistrement réussit', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const gone = api.addLabel(ALICE, 'Éphémère');
    const task = api.addTask(ALICE, { title: 'Orpheline' });
    api.attach(task, travail, gone);
    await signInAs(page, api, ALICE, '/taches');
    api.respondOnce('GET', LABELS, { status: 500 });
    await page.getByRole('link', { name: 'Modifier la tâche Orpheline' }).click();
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group).toContainText("Les étiquettes n'ont pas pu être chargées.");
    api.removeLabel(gone.id);
    await group.getByRole('button', { name: 'Réessayer' }).click();
    await expect(group.getByRole('checkbox', { name: 'Travail' })).toBeChecked();
    await expect(page.getByRole('status').filter({ hasText: "Une étiquette n'existe plus" })).toHaveText("Une étiquette n'existe plus : elle a été retirée de la tâche.");
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL('/taches');
    expect(api.callsTo('PATCH', TASK_ONE)).toHaveLength(1);
    expect(api.callsTo('PATCH', TASK_ONE)[0]?.body).toMatchObject({ labelIds: [travail.id] });
    expect(task.labelIds).toEqual([travail.id]);
  });

  test('CA171 : étiquette supprimée pendant que le formulaire est ouvert, 422, liste relue, étiquette retirée, nouvel envoi réussi', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const gone = api.addLabel(ALICE, 'Éphémère');
    const task = api.addTask(ALICE, { title: 'Ouverte' });
    api.attach(task, travail, gone);
    await signInAs(page, api, ALICE, `/taches/${task.id}`);
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group.getByRole('checkbox', { name: 'Éphémère' })).toBeChecked();
    api.removeLabel(gone.id); // le formulaire ouvert l'envoie encore
    const readsBefore = api.callsTo('GET', LABELS).length;
    await page.getByRole('button', { name: 'Enregistrer' }).click();

    await expect(page.getByRole('status').filter({ hasText: "Une étiquette n'existe plus" })).toBeVisible();
    await expect(group.getByRole('checkbox', { name: 'Éphémère' })).toHaveCount(0);
    await expect(group.getByRole('checkbox', { name: 'Travail' })).toBeChecked();
    await expect(group.locator('#label-picker-error')).toHaveCount(0);
    expect(api.callsTo('GET', LABELS).length).toBe(readsBefore + 1);
    expect(api.callsTo('PATCH', TASK_ONE)).toHaveLength(1);
    const first = api.callsTo('PATCH', TASK_ONE)[0]?.body as { labelIds: number[] };
    expect([...first.labelIds].sort()).toEqual([travail.id, gone.id].sort());

    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL('/taches');
    expect(api.callsTo('PATCH', TASK_ONE)).toHaveLength(2);
    expect(api.callsTo('PATCH', TASK_ONE)[1]?.body).toMatchObject({ labelIds: [travail.id] });
    expect(task.labelIds).toEqual([travail.id]);
  });

  test('CA171 : en création, l\'échec du chargement dit que la tâche sera créée sans étiquette ; en modification, que les étiquettes ne seront pas modifiées', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    const task = api.addTask(ALICE, { title: 'Existante' });
    await signInAs(page, api, ALICE, '/connexion');
    api.rule('GET', LABELS, () => ({ status: 500 }));
    await page.goto('/taches/nouvelle');
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group).toContainText('La tâche sera créée sans étiquette.');
    await expect(group).not.toContainText('ne seront pas modifiées');
    await page.goto(`/taches/${task.id}`);
    await expect(group).toContainText('les étiquettes de la tâche ne seront pas modifiées');
    await expect(group).not.toContainText('sera créée sans étiquette');
  });

  test('CA171 : pendant le chargement des étiquettes, le groupe annonce le chargement (aria-busy) et labelIds n\'est pas envoyé', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const task = api.addTask(ALICE, { title: 'Lente' });
    api.attach(task, travail);
    await signInAs(page, api, ALICE, '/taches');
    const hold = api.hold('GET', LABELS);
    await page.getByRole('link', { name: 'Modifier la tâche Lente' }).click();
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group).toHaveAttribute('aria-busy', 'true');
    await expect(group.getByText('Chargement des étiquettes…')).toBeVisible();
    await expect(page.getByLabel('Titre')).toHaveValue('Lente');
    await page.getByLabel('Titre').fill('Lente modifiée');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL('/taches');
    expect(Object.keys(api.callsTo('PATCH', TASK_ONE)[0]?.body as object)).not.toContain('labelIds');
    expect(task.labelIds).toEqual([travail.id]);
    hold.release();
  });
});

// --- Liste : étiquettes en texte et filtre (CA172 à CA175) ---

test.describe('Liste des tâches : étiquettes affichées (CA172)', () => {
  test('CA172 : les étiquettes sont du texte, HTML non interprété, emoji et accents corrects, aucune couleur seule', async ({ page, api }) => {
    const html = api.addLabel(ALICE, '<b>x</b>');
    const ete = api.addLabel(ALICE, 'Été ☀️');
    api.attach(api.addTask(ALICE, { title: 'Décorée' }), html, ete);
    api.addTask(ALICE, { title: 'Nue' });
    await signInAs(page, api, ALICE, '/taches');

    const row = taskRow(page, 'Décorée');
    await expect(row.getByText('Étiquettes', { exact: true })).toBeVisible();
    await expect(row.locator('.label-tags li')).toHaveText(['<b>x</b>', 'Été ☀️']);
    await expect(row.locator('b')).toHaveCount(0);
    await expect(taskRow(page, 'Nue').getByText('Étiquettes', { exact: true })).toHaveCount(0);
  });
});

test.describe('Liste des tâches : filtre par étiquettes (CA173 à CA175)', () => {
  function seedFilter(api: FakeApi): { travail: FakeLabel; maison: FakeLabel; urgent: FakeLabel } {
    const travail = api.addLabel(ALICE, 'Travail');
    const maison = api.addLabel(ALICE, 'Maison');
    const urgent = api.addLabel(ALICE, 'Urgent');
    api.attach(api.addTask(ALICE, { title: 'T1', status: 'a_faire' }), travail);
    api.attach(api.addTask(ALICE, { title: 'TU', status: 'en_cours' }), travail, urgent);
    api.attach(api.addTask(ALICE, { title: 'M1', status: 'a_faire' }), maison);
    api.attach(api.addTask(ALICE, { title: 'TMU', status: 'en_cours' }), travail, maison, urgent);
    api.addTask(ALICE, { title: 'Sans', status: 'a_faire' });
    return { travail, maison, urgent };
  }

  test('CA173, CA158 : une étiquette puis deux (ET), adresse avec label répété, nombre de résultats annoncé', async ({ page, api }) => {
    const { travail, urgent } = seedFilter(api);
    await signInAs(page, api, ALICE, '/taches');
    const filter = page.getByRole('group', { name: 'Filtrer par étiquettes (5 au plus)' });
    await expect(filter).toBeVisible();

    await filter.getByRole('checkbox', { name: 'Travail' }).check();
    await expect(page).toHaveURL(`/taches?label=${travail.id}`);
    await expect(page.locator('li.task .task-title')).toHaveText(['TMU', 'TU', 'T1']);
    await expect(page.getByRole('status').filter({ hasText: 'avec cette étiquette' })).toHaveText('3 tâches avec cette étiquette');

    await filter.getByRole('checkbox', { name: 'Urgent' }).check();
    await expect(page).toHaveURL(`/taches?label=${travail.id}&label=${urgent.id}`);
    await expect(page.locator('li.task .task-title')).toHaveText(['TMU', 'TU']);
    await expect(page.getByRole('status').filter({ hasText: 'avec ces étiquettes' })).toHaveText('2 tâches avec ces étiquettes');
    const last = api.callsTo('GET', TASKS).at(-1);
    expect(last?.query.getAll('label')).toEqual([String(travail.id), String(urgent.id)]);
    expect(page.url()).not.toContain('label[]');
    expect(last?.path + '?' + last?.query.toString()).not.toContain('label%5B');
  });

  test('CA173, CA159 : le filtre se combine au statut, repart de la page 1 et reste visible, avec « Retirer »', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const other = api.addLabel(ALICE, 'Autre');
    api.addTasks(ALICE, 45, (i) => ({ title: `Tâche ${i + 1}`, status: 'en_cours', labelIds: i % 2 === 0 ? [travail.id] : [other.id] }));
    await signInAs(page, api, ALICE, '/taches?status=en_cours&page=2');
    await expect(page.getByText('Page 2 sur 3')).toBeVisible();

    await page.getByRole('checkbox', { name: 'Travail' }).check();

    await expect(page).toHaveURL(`/taches?status=en_cours&label=${travail.id}`);
    await expect(page.getByText('23 tâches avec le statut « En cours » et cette étiquette')).toBeVisible();
    await expect(page.getByText('Page 1 sur 2')).toBeVisible();
    await expect(page.locator('li.task')).toHaveCount(20);
    const last = api.callsTo('GET', TASKS).at(-1);
    expect(last?.query.get('page')).toBe('1');
    expect(last?.query.get('status')).toBe('en_cours');
    expect(last?.query.getAll('label')).toEqual([String(travail.id)]);

    await expect(page.getByRole('checkbox', { name: 'Travail' })).toBeChecked();
    await expect(page.getByRole('button', { name: 'En cours', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page).toHaveURL(`/taches?status=en_cours&label=${travail.id}&page=2`);
    await expect(page.locator('li.task')).toHaveCount(3);

    // Changer le statut garde l'étiquette et ramène à la page 1.
    await page.getByRole('button', { name: 'Terminée', exact: true }).click();
    await expect(page).toHaveURL(`/taches?status=terminee&label=${travail.id}`);

    await page.getByRole('button', { name: 'Toutes', exact: true }).click();
    await page.getByRole('button', { name: 'Retirer le filtre Travail' }).click();
    await expect(page).toHaveURL('/taches');
    await expect(page.getByRole('checkbox', { name: 'Travail' })).not.toBeChecked();
    await expect(page.getByText('45 tâches', { exact: true })).toBeVisible();
  });

  test('CA173 : une adresse avec label répété coche les deux cases, affiche les filtres actifs et appelle l\'API avec le paramètre répété', async ({ page, api }) => {
    const { travail, maison, urgent } = seedFilter(api);
    await signInAs(page, api, ALICE, `/taches?label=${travail.id}&label=${urgent.id}&label=${travail.id}&label=abc&label=0`);
    await expect(page.getByRole('checkbox', { name: 'Travail' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Urgent' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Maison' })).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Retirer le filtre Travail' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retirer le filtre Urgent' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retirer le filtre Maison' })).toHaveCount(0);
    await expect(page.locator('li.task .task-title')).toHaveText(['TMU', 'TU']);
    expect(api.callsTo('GET', TASKS).at(-1)?.query.getAll('label')).toEqual([String(travail.id), String(urgent.id)]);
    expect(maison.id).toBeGreaterThan(0);
  });

  test('CA173 : un filtre porte au plus 5 étiquettes, les cases non cochées deviennent inactives avec un message', async ({ page, api }) => {
    const labels = manyLabels(api, 6);
    api.attach(api.addTask(ALICE, { title: 'Toutes' }), ...labels);
    await signInAs(page, api, ALICE, '/taches');
    const filter = page.getByRole('group', { name: 'Filtrer par étiquettes (5 au plus)' });
    for (let index = 1; index <= 5; index += 1) {
      await filter.getByRole('checkbox', { name: `Étiquette 0${index}` }).check();
    }
    await expect(filter.getByRole('checkbox', { name: 'Étiquette 06' })).toBeDisabled();
    await expect(filter.getByRole('checkbox', { name: 'Étiquette 05' })).toBeEnabled();
    await expect(filter).toContainText('Vous avez atteint le maximum de 5 étiquettes dans le filtre.');
    // Une adresse écrite à la main avec 6 étiquettes est ramenée à 5.
    await page.goto(`/taches?${labels.map((label) => `label=${label.id}`).join('&')}`);
    await expect(filter.getByRole('checkbox', { name: /Étiquette 0[1-5]/ }).first()).toBeChecked();
    await expect(filter.getByRole('checkbox', { name: 'Étiquette 06' })).not.toBeChecked();
    expect(api.callsTo('GET', TASKS).at(-1)?.query.getAll('label')).toHaveLength(5);
  });

  test('CA174 : sans aucune tâche, le message « aucune tâche » ; filtre sans résultat, « aucune tâche avec cette étiquette » avec moyen de le retirer', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    api.addLabel(ALICE, 'Vide');
    api.attach(api.addTask(ALICE, { title: 'Seule' }), travail);
    await signInAs(page, api, ALICE, '/taches');

    await page.getByRole('checkbox', { name: 'Vide' }).check();
    await expect(page.getByText('Aucune tâche avec cette étiquette.')).toBeVisible();
    await expect(page.getByText("Vous n'avez encore aucune tâche.")).toHaveCount(0);
    await expect(page.locator('li.task')).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Travail' }).check(); // 2 étiquettes, ET : toujours rien
    await expect(page.getByText('Aucune tâche avec ces étiquettes.')).toBeVisible();
    await page.getByRole('button', { name: 'Retirer le filtre', exact: true }).click();
    await expect(page).toHaveURL('/taches');
    await expect(page.locator('li.task')).toHaveCount(1);
  });

  test('CA174 : le filtre d\'étiquette combiné au statut sans résultat dit « avec le statut … et cette étiquette »', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    api.attach(api.addTask(ALICE, { title: 'Seule', status: 'a_faire' }), travail);
    await signInAs(page, api, ALICE, `/taches?status=terminee&label=${travail.id}`);
    await expect(page.getByText('Aucune tâche avec le statut « Terminée » et cette étiquette.')).toBeVisible();
    await page.getByRole('button', { name: 'Retirer les filtres' }).click();
    await expect(page).toHaveURL('/taches');
    await expect(page.locator('li.task')).toHaveCount(1);
  });

  test('CA174 : une étiquette sans tâche mène à 200 et liste vide, pas à une erreur', async ({ page, api }) => {
    const vide = api.addLabel(ALICE, 'Vide');
    api.addTask(ALICE, { title: 'Quelconque' });
    await signInAs(page, api, ALICE, `/taches?label=${vide.id}`);
    await expect(page.getByText('Aucune tâche avec cette étiquette.')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('CA174 : sans étiquette, pas de filtre vide inutilisable mais un renvoi vers l\'écran « Étiquettes »', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Une' });
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.getByRole('group', { name: /Filtrer par étiquettes/ })).toHaveCount(0);
    await expect(page.getByText("Vous n'avez encore aucune étiquette.")).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Créer des étiquettes' }).click();
    await expect(page).toHaveURL('/etiquettes');
  });

  test('CA175 : le filtre vise une étiquette supprimée ailleurs (422), message « n\'existe plus », filtre retiré, liste rafraîchie', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const ephemere = api.addLabel(ALICE, 'Éphémère');
    api.attach(api.addTask(ALICE, { title: 'Garde' }), travail, ephemere);
    api.addTask(ALICE, { title: 'Autre' });
    await signInAs(page, api, ALICE, `/taches?label=${travail.id}&label=${ephemere.id}`);
    await expect(page.locator('li.task .task-title')).toHaveText(['Garde']);

    api.removeLabel(ephemere.id); // autre onglet ou autre appareil
    await page.getByRole('button', { name: 'Retirer le filtre Travail' }).click(); // nouvelle liste : 422 avec le seul filtre restant
    await expect(page).toHaveURL('/taches');
    await expect(page.locator('li.task')).toHaveCount(2);
    await expect(page.locator('li.task .task-title')).toHaveText(['Autre', 'Garde']);

    // Cas visé : l'adresse porte encore l'étiquette supprimée.
    const gone = api.addLabel(ALICE, 'Disparaît');
    await page.goto(`/taches?label=${travail.id}&label=${gone.id}`);
    await expect(page.getByRole('button', { name: 'Retirer le filtre Disparaît' })).toBeVisible();
    api.removeLabel(gone.id);
    await page.getByRole('button', { name: 'À faire', exact: true }).click(); // nouvelle liste, avec l'étiquette disparue
    await expect(page.getByText("Cette étiquette n'existe plus. Le filtre correspondant a été retiré.")).toBeVisible();
    await expect(page).toHaveURL(`/taches?status=a_faire&label=${travail.id}`);
    await expect(page.getByRole('button', { name: 'Retirer le filtre Disparaît' })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Disparaît' })).toHaveCount(0); // la liste des étiquettes est relue
    await expect(page.getByRole('checkbox', { name: 'Travail' })).toBeChecked();
    await expect(page.locator('li.task')).toHaveCount(1);
    await expect(page.locator('li.task .task-title')).toHaveText(['Garde']);
  });

  test('CA175 : adresse ouverte avec une étiquette inconnue, message, filtre retiré, liste complète', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    api.addTasks(ALICE, 2);
    await signInAs(page, api, ALICE, '/taches?label=9999');
    await expect(page.getByText("Cette étiquette n'existe plus. Le filtre correspondant a été retiré.")).toBeVisible();
    await expect(page).toHaveURL('/taches');
    await expect(page.locator('li.task')).toHaveCount(2);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('CA175 : deux étiquettes disparues, message au pluriel', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    api.addTask(ALICE);
    await signInAs(page, api, ALICE, '/taches?label=8001&label=8002');
    await expect(page.getByText("Ces étiquettes n'existent plus. Les filtres correspondants ont été retirés.")).toBeVisible();
    await expect(page).toHaveURL('/taches');
  });

  test('CA175 : le 422 d\'une étiquette d\'un autre compte donne le même résultat que celui d\'une étiquette inexistante', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    const foreign = api.addLabel(BOB, 'Étrangère de Bob');
    api.addTask(ALICE, { title: 'Une' });
    await signInAs(page, api, ALICE, `/taches?label=${foreign.id}`);
    await expect(page.getByText("Cette étiquette n'existe plus. Le filtre correspondant a été retiré.")).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Étrangère de Bob');
    await expect(page).toHaveURL('/taches');
  });

  test('CA175 : un renommage fait ailleurs est visible au prochain affichage', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    api.attach(api.addTask(ALICE, { title: 'T' }), travail);
    await signInAs(page, api, ALICE, '/taches');
    await expect(taskRow(page, 'T').locator('.label-tags li')).toHaveText(['Travail']);
    travail.name = 'Bureau';
    await page.reload();
    await expect(taskRow(page, 'T').locator('.label-tags li')).toHaveText(['Bureau']);
    await expect(page.getByRole('checkbox', { name: 'Bureau' })).toBeVisible();
  });

  test('CA173 : « précédent » du navigateur revient au filtre précédent', async ({ page, api }) => {
    const { travail, urgent } = seedFilter(api);
    await signInAs(page, api, ALICE, '/taches');
    await page.getByRole('checkbox', { name: 'Travail' }).check();
    await page.getByRole('checkbox', { name: 'Urgent' }).check();
    await expect(page).toHaveURL(`/taches?label=${travail.id}&label=${urgent.id}`);
    await page.goBack();
    await expect(page).toHaveURL(`/taches?label=${travail.id}`);
    await expect(page.getByRole('checkbox', { name: 'Urgent' })).not.toBeChecked();
    await expect(page.locator('li.task .task-title')).toHaveText(['TMU', 'TU', 'T1']);
  });

  test('CA176 : échec du chargement des étiquettes dans le filtre, message, « Réessayer » ; les tâches restent affichées', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    api.addTask(ALICE, { title: 'Reste' });
    await signInAs(page, api, ALICE, '/connexion');
    api.respondOnce('GET', LABELS, { status: 500 });
    await page.goto('/taches');
    const filter = page.getByRole('group', { name: /Filtrer par étiquettes/ });
    await expect(filter).toContainText("Les étiquettes n'ont pas pu être chargées.");
    await expect(page.locator('li.task')).toHaveCount(1);
    await filter.getByRole('button', { name: 'Réessayer' }).click();
    await expect(filter.getByRole('checkbox', { name: 'Travail' })).toBeVisible();
  });

  test('CA172 : le filtre actif ne montre jamais un nom d\'étiquette d\'un autre compte', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    api.addLabel(BOB, 'Secret de Bob');
    api.addTask(ALICE);
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.locator('body')).not.toContainText('Secret de Bob');
  });
});

// --- Clavier et lecteur d'écran (CA177) ---

test.describe('Clavier et lecteur d\'écran (CA177)', () => {
  test('CA177 : filtre au clavier, case cochée avec Espace, focus conservé sur la case, nombre de résultats dans une zone role=status', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    api.addLabel(ALICE, 'Maison');
    api.attach(api.addTask(ALICE, { title: 'T1' }), travail);
    api.addTask(ALICE, { title: 'Sans' });
    await signInAs(page, api, ALICE, '/taches');

    const box = page.getByRole('checkbox', { name: 'Travail' });
    await box.focus();
    await page.keyboard.press('Space');
    await expect(box).toBeChecked();
    await expect(box).toBeFocused();
    await expect(page).toHaveURL(`/taches?label=${travail.id}`);
    await expect(page.locator('[role="status"]', { hasText: '1 tâche avec cette étiquette' })).toBeVisible();
    // Le nom lu pour la case est le nom de l'étiquette, son état vient du rôle « checkbox ».
    await expect(page.getByRole('group', { name: 'Filtrer par étiquettes (5 au plus)' }).getByRole('checkbox', { name: 'Travail', checked: true })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Filtrer par étiquettes (5 au plus)' }).getByRole('checkbox', { name: 'Maison', checked: false })).toBeVisible();
    // Le bouton « Retirer » porte le nom du filtre ; le retirer rend le focus aux résultats.
    await page.getByRole('button', { name: 'Retirer le filtre Travail' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/taches');
    await expect(page.getByRole('heading', { level: 2, name: 'Résultats' })).toBeFocused();
  });

  test('CA177 : Tab parcourt le formulaire de tâche dans l\'ordre, les cases se cochent avec Espace, un focus visible partout', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    api.addLabel(ALICE, 'Maison');
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    await page.getByRole('checkbox', { name: 'Maison' }).focus(); // ordre alphabétique de l'API : Maison, puis Travail
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('#dueDate, input[type="date"]') !== null)).toBe(true);
    for (let step = 0; step < 8; step += 1) {
      await page.keyboard.press('Tab');
      if (await page.getByRole('checkbox', { name: 'Maison' }).evaluate((element) => element === document.activeElement)) {
        break;
      }
    }
    await expect(page.getByRole('checkbox', { name: 'Maison' })).toBeFocused();
    const ring = await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement as Element);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    expect(ring.style === 'none' || ring.width < 2).toBe(false);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('checkbox', { name: 'Travail' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.getByRole('checkbox', { name: 'Travail' })).toBeChecked();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Créer la tâche' })).toBeFocused();
    await page.getByLabel('Titre').fill('Clavier');
    await page.getByRole('button', { name: 'Créer la tâche' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/taches');
    expect(api.tasks[0]?.labelIds).toEqual([travail.id]);
  });

  test('CA177 : écran Étiquettes, création, renommage et suppression au clavier seul, focus visible et noms accessibles', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/etiquettes');
    await expect(page.getByLabel('Nom', { exact: true })).toBeVisible(); // champ de création avec étiquette associée
    expect(await page.locator('#label-name').getAttribute('aria-describedby')).toContain('label-name-hint');

    await page.locator('#label-name').focus();
    await page.keyboard.type('Maison');
    await page.keyboard.press('Enter');
    await expect(labelRow(page, 'Maison')).toBeVisible();

    // Parcours Tab depuis le champ : bouton Créer, puis les boutons de la première ligne, chacun avec son nom.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: "Créer l'étiquette" })).toBeFocused();
    await page.keyboard.press('Tab');
    expect(await focusedText(page)).toBe("button|Renommer l'étiquette Maison");
    await page.keyboard.press('Tab');
    expect(await focusedText(page)).toBe("button|Supprimer l'étiquette Maison");
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: "Supprimer l'étiquette Maison" })).toBeFocused();
  });

  test('CA177 : après une suppression confirmée, le focus ne se perd pas (il va sur « Mes étiquettes »)', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/etiquettes');
    await page.getByRole('button', { name: "Supprimer l'étiquette Travail" }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('li.label-item')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Mes étiquettes' })).toBeFocused();
  });

  test('CA177 : chaque champ a une étiquette associée et chaque erreur est reliée à son champ (création, renommage, formulaire de tâche)', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/etiquettes');
    const problems = () =>
      page.evaluate(() => {
        const found: string[] = [];
        for (const control of document.querySelectorAll<HTMLElement>('main input:not([type="hidden"]), main select, main textarea')) {
          const labelled = (control.id !== '' && document.querySelector(`label[for="${control.id}"]`) !== null) || control.closest('label') !== null;
          if (!labelled) {
            found.push(`sans étiquette : ${control.id || control.tagName}`);
          }
        }
        for (const error of document.querySelectorAll<HTMLElement>('main .field-error')) {
          const control = error.parentElement?.querySelector<HTMLElement>('input, select, textarea');
          if (control !== null && control !== undefined && !(control.getAttribute('aria-describedby') ?? '').split(' ').includes(error.id)) {
            found.push(`erreur non reliée : ${error.id}`);
          }
          if (error.getAttribute('role') !== 'alert') {
            found.push(`erreur non annoncée : ${error.id}`);
          }
        }
        return found;
      });
    expect(await problems()).toEqual([]);
    await createLabelOnScreen(page, '');
    await expect(page.locator('.field-error')).toHaveCount(1);
    expect(await problems()).toEqual([]);
    await page.getByRole('button', { name: "Renommer l'étiquette Travail" }).click();
    expect(await problems()).toEqual([]);
    await page.getByLabel("Nouveau nom de l'étiquette « Travail »").fill('');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('.field-error')).toHaveCount(2);
    expect(await problems()).toEqual([]);
    await page.goto('/taches/nouvelle');
    await expect(page.getByRole('checkbox', { name: 'Travail' })).toBeVisible();
    expect(await problems()).toEqual([]);
  });

  test('CA177 : les cases du sélecteur et du filtre sont lues avec leur nom et leur état, dans un groupe nommé par sa légende', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    api.addLabel(ALICE, 'Maison');
    const task = api.addTask(ALICE, { title: 'Lue' });
    api.attach(task, travail);
    await signInAs(page, api, ALICE, `/taches/${task.id}`);
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group.getByRole('checkbox', { name: 'Travail', checked: true })).toBeVisible();
    await expect(group.getByRole('checkbox', { name: 'Maison', checked: false })).toBeVisible();
    expect(await group.getAttribute('aria-describedby')).toContain('label-picker-hint');
  });
});
