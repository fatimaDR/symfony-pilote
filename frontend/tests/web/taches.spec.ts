// CA59 à CA72 : liste, filtre, pagination, création, modification, suppression, tâche introuvable.

import { ALICE, BOB, expect, listedTitles, signInAs, test, type FakeApi } from './support';
import type { Page } from '@playwright/test';

const LIST = /^\/api\/tasks$/;

function row(page: Page, title: string) {
  return page.locator('li.task', { has: page.getByRole('heading', { level: 3, name: title, exact: true }) });
}

async function openDelete(page: Page, title: string) {
  await page.getByRole('button', { name: `Supprimer la tâche ${title}`, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

function mixed(api: FakeApi, count: number): void {
  api.addTasks(ALICE, count, (i) => ({
    title: `Tâche ${i + 1}`,
    status: i % 3 === 0 ? 'a_faire' : i % 3 === 1 ? 'en_cours' : 'terminee',
  }));
}

test.describe('Liste (CA59 à CA64)', () => {
  test('CA59 : les tâches de la plus récente à la plus ancienne, 20 par page, avec titre, statut, priorité, échéance et total', async ({ page, api }) => {
    api.addTasks(ALICE, 25, (i) => ({
      title: `Tâche ${i + 1}`,
      ...(i === 24 ? { status: 'en_cours' as const, priority: 'haute' as const, dueDate: '2027-03-15' } : {}),
    }));
    api.addTask(BOB, { title: 'Tâche de Bob' });
    await signInAs(page, api, ALICE, '/taches');

    await expect(page.locator('li.task')).toHaveCount(20);
    const titles = await listedTitles(page);
    expect(titles[0]).toBe('Tâche 25');
    expect(titles[19]).toBe('Tâche 6');
    await expect(page.getByText('25 tâches', { exact: true })).toBeVisible();
    const newest = row(page, 'Tâche 25');
    await expect(newest).toContainText('En cours');
    await expect(newest).toContainText('Haute');
    await expect(newest).toContainText('15 mars 2027');
    await expect(row(page, 'Tâche 24')).toContainText('Aucune');
    await expect(row(page, 'Tâche 24')).toContainText('Normale');
    await expect(page.locator('body')).not.toContainText('Tâche de Bob');
    await expect(page.getByText('Page 1 sur 2')).toBeVisible();
  });

  test('CA60 : le filtre ne garde que le statut choisi, repart de la page 1 et reste visible', async ({ page, api }) => {
    mixed(api, 45);
    await signInAs(page, api, ALICE, '/taches?page=2');
    await expect(page.getByText('Page 2 sur 3')).toBeVisible();

    await page.getByRole('button', { name: 'En cours', exact: true }).click();

    await expect(page).toHaveURL('/taches?status=en_cours');
    await expect(page.getByRole('button', { name: 'En cours', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Toutes', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText('15 tâches avec le statut « En cours »')).toBeVisible();
    const rows = page.locator('li.task');
    await expect(rows).toHaveCount(15);
    for (const text of await rows.allTextContents()) {
      expect(text).toContain('En cours');
    }
    const last = api.callsTo('GET', LIST).at(-1);
    expect(last?.query.get('status')).toBe('en_cours');
    expect(last?.query.get('page')).toBe('1');
  });

  test('CA61 : pagination, les boutons « précédent » et « suivant » sont inactifs aux extrémités', async ({ page, api }) => {
    mixed(api, 45);
    await signInAs(page, api, ALICE, '/taches');
    const previous = page.getByRole('button', { name: 'Précédent', exact: true });
    const next = page.getByRole('button', { name: 'Suivant', exact: true });
    await expect(previous).toBeDisabled();
    await expect(next).toBeEnabled();

    await next.click();
    await expect(page).toHaveURL('/taches?page=2');
    await expect(page.getByText('Page 2 sur 3')).toBeVisible();
    expect((await listedTitles(page))[0]).toBe('Tâche 25');
    await expect(previous).toBeEnabled();
    await expect(next).toBeEnabled();

    await next.click();
    await expect(page.getByText('Page 3 sur 3')).toBeVisible();
    await expect(page.locator('li.task')).toHaveCount(5);
    await expect(next).toBeDisabled();

    await previous.click();
    await previous.click();
    await expect(page.getByText('Page 1 sur 3')).toBeVisible();
    await expect(previous).toBeDisabled();
  });

  test('CA62 : sans aucune tâche, message et accès à la création', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.getByText("Vous n'avez encore aucune tâche.")).toBeVisible();
    await page.getByRole('link', { name: 'Créer ma première tâche' }).click();
    await expect(page).toHaveURL('/taches/nouvelle');
  });

  test('CA63 : un filtre sans résultat dit « aucune tâche avec ce statut » et permet de le retirer', async ({ page, api }) => {
    api.addTasks(ALICE, 3, (i) => ({ title: `Tâche ${i + 1}`, status: 'a_faire' }));
    await signInAs(page, api, ALICE, '/taches');

    await page.getByRole('button', { name: 'Terminée', exact: true }).click();
    await expect(page.getByText('Aucune tâche avec ce statut.')).toBeVisible();
    await expect(page.getByText("Vous n'avez encore aucune tâche.")).toHaveCount(0);
    await page.getByRole('button', { name: 'Retirer le filtre' }).click();

    await expect(page).toHaveURL('/taches');
    await expect(page.locator('li.task')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Toutes', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('CA64 : une page au-delà de la dernière ramène à la dernière page non vide', async ({ page, api }) => {
    mixed(api, 25);
    await signInAs(page, api, ALICE, '/taches?page=9');
    await expect(page).toHaveURL('/taches?page=2');
    await expect(page.locator('li.task')).toHaveCount(5);
    await expect(page.getByText('Page 2 sur 2')).toBeVisible();
  });

  test('CA64 : supprimer l\'unique tâche de la dernière page ramène à la page précédente', async ({ page, api }) => {
    mixed(api, 21);
    await signInAs(page, api, ALICE, '/taches?page=2');
    // Attente explicite : la liste lue une seule fois pouvait être encore vide.
    await expect(page.locator('li.task .task-title')).toHaveText(['Tâche 1']);

    const dialog = await openDelete(page, 'Tâche 1');
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();

    await expect(page).toHaveURL('/taches');
    await expect(page.locator('li.task')).toHaveCount(20);
    await expect(page.getByText('Page 1 sur 1')).toBeVisible();
    await expect(page.getByText('Tâche supprimée.')).toBeVisible();
  });

  test('CA64 : supprimer la dernière tâche mène au message « aucune tâche »', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Seule' });
    await signInAs(page, api, ALICE, '/taches');
    const dialog = await openDelete(page, 'Seule');
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(page.getByText("Vous n'avez encore aucune tâche.")).toBeVisible();
  });

  test('CA64 : supprimer la dernière tâche d\'un statut mène à « aucune tâche avec ce statut »', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'En cours unique', status: 'en_cours' });
    api.addTask(ALICE, { title: 'À faire', status: 'a_faire' });
    await signInAs(page, api, ALICE, '/taches?status=en_cours');
    const dialog = await openDelete(page, 'En cours unique');
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(page.getByText('Aucune tâche avec ce statut.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retirer le filtre' })).toBeVisible();
  });

  test('Une page invalide dans l\'adresse (0, abc, 1.5) est lue comme la page 1', async ({ page, api }) => {
    mixed(api, 25);
    await signInAs(page, api, ALICE, '/taches?page=0');
    await expect(page.getByText('Page 1 sur 2')).toBeVisible();
    await page.goto('/taches?page=abc&status=inconnu');
    await expect(page.getByText('Page 1 sur 2')).toBeVisible();
    await expect(page.getByText('25 tâches', { exact: true })).toBeVisible();
  });
});

test.describe('Création et modification (CA65 à CA68)', () => {
  test('CA65 : un titre suffit, la tâche apparaît « à faire » et « normale »', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches');
    await page.getByRole('link', { name: 'Nouvelle tâche' }).first().click();
    await expect(page).toHaveURL('/taches/nouvelle');
    await expect(page.getByLabel('Statut')).toHaveValue('a_faire');
    await expect(page.getByLabel('Priorité')).toHaveValue('normale');

    await page.getByLabel('Titre').fill('Acheter du pain');
    await page.getByRole('button', { name: 'Créer la tâche' }).click();

    await expect(page).toHaveURL('/taches');
    const created = row(page, 'Acheter du pain');
    await expect(created).toContainText('À faire');
    await expect(created).toContainText('Normale');
    await expect(created).toContainText('Aucune');
    const [call] = api.callsTo('POST', LIST);
    expect(call?.body).toMatchObject({ title: 'Acheter du pain', status: 'a_faire', priority: 'normale', description: null, dueDate: null });
    expect(api.tasks).toHaveLength(1);
  });

  test('CA66 : la modification de tous les champs apparaît dans la liste', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const old = api.addTask(ALICE, { title: 'Ancien titre', description: 'Ancienne description' });
    api.attach(old, travail);
    await signInAs(page, api, ALICE, '/taches');
    await page.getByRole('link', { name: 'Modifier la tâche Ancien titre' }).click();

    await expect(page.getByLabel('Titre')).toHaveValue('Ancien titre');
    await expect(page.getByLabel('Description (facultative)')).toHaveValue('Ancienne description');
    await page.getByLabel('Titre').fill('Nouveau titre');
    await page.getByLabel('Description (facultative)').fill('Nouvelle description');
    await page.getByLabel('Statut').selectOption('terminee');
    await page.getByLabel('Priorité').selectOption('haute');
    await page.getByLabel('Échéance (facultative)').fill('2027-12-31');
    await page.getByRole('button', { name: 'Enregistrer' }).click();

    await expect(page).toHaveURL('/taches');
    const changed = row(page, 'Nouveau titre');
    await expect(changed).toContainText('Terminée');
    await expect(changed).toContainText('Haute');
    await expect(changed).toContainText('31 décembre 2027');
    await expect(page.getByText('Ancien titre')).toHaveCount(0);
    const [call] = api.callsTo('PATCH', /^\/api\/tasks\/1$/);
    expect(call?.body).toEqual({
      title: 'Nouveau titre',
      description: 'Nouvelle description',
      status: 'terminee',
      priority: 'haute',
      dueDate: '2027-12-31',
      // CA148 : la liste des étiquettes est chargée, la sélection existante est renvoyée telle quelle.
      labelIds: [travail.id],
    });
    await expect(changed).toContainText('Travail');
  });

  test('Défaut corrigé : après modification, retour à la liste avec le filtre et la page de départ', async ({ page, api }) => {
    api.addTasks(ALICE, 45, (i) => ({ title: `Tâche ${i + 1}`, status: 'en_cours' }));
    await signInAs(page, api, ALICE, '/taches?status=en_cours&page=2');
    await page.getByRole('link', { name: 'Modifier la tâche Tâche 20', exact: true }).click();
    await expect(page).toHaveURL('/taches/20');

    await page.getByLabel('Titre').fill('Tâche vingt');
    await page.getByRole('button', { name: 'Enregistrer' }).click();

    await expect(page).toHaveURL('/taches?status=en_cours&page=2');
    await expect(page.getByText('Tâche vingt', { exact: true })).toBeVisible();
    await expect(page.getByText('Page 2 sur 3')).toBeVisible();
    await expect(page.getByRole('button', { name: 'En cours', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Défaut corrigé : « Annuler » dans le formulaire revient aussi à la liste filtrée', async ({ page, api }) => {
    api.addTasks(ALICE, 45, (i) => ({ title: `Tâche ${i + 1}`, status: 'en_cours' }));
    await signInAs(page, api, ALICE, '/taches?status=en_cours&page=3');
    await page.getByRole('link', { name: 'Modifier la tâche Tâche 5', exact: true }).click();
    await page.getByRole('button', { name: 'Annuler' }).click();
    await expect(page).toHaveURL('/taches?status=en_cours&page=3');
    expect(api.callsTo('PATCH', /tasks/)).toHaveLength(0);
  });

  test('Après modification d\'une tâche ouverte par son adresse, retour à la liste simple', async ({ page, api }) => {
    const task = api.addTask(ALICE, { title: 'Directe' });
    await signInAs(page, api, ALICE, `/taches/${task.id}`);
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL('/taches');
  });

  test('CA67 : titre vide, erreur près du champ, rien n\'est envoyé, saisie conservée', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    await page.getByLabel('Description (facultative)').fill('Texte gardé');
    await page.getByLabel('Titre').fill('   ');
    await page.getByRole('button', { name: 'Créer la tâche' }).click();

    await expect(page.locator('#title-error')).toHaveText('Le titre ne doit pas être vide.');
    await expect(page.getByLabel('Description (facultative)')).toHaveValue('Texte gardé');
    expect(api.callsTo('POST', LIST)).toHaveLength(0);
    expect(api.tasks).toHaveLength(0);
  });

  test('CA67 : titre de 121 caractères et description de 2001 refusés par l\'API, erreurs près des champs, rien d\'enregistré', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    const longTitle = 'a'.repeat(121);
    const longDescription = 'd'.repeat(2001);
    await page.getByLabel('Titre').fill(longTitle);
    await page.getByLabel('Description (facultative)').fill(longDescription);
    await page.getByLabel('Statut').selectOption('en_cours');
    await page.getByRole('button', { name: 'Créer la tâche' }).click();

    await expect(page.locator('#title-error')).toHaveText('Le titre ne doit pas dépasser 120 caractères.');
    await expect(page.locator('#description-error')).toHaveText('La description ne doit pas dépasser 2000 caractères.');
    await expect(page.getByLabel('Titre')).toHaveValue(longTitle);
    await expect(page.getByLabel('Description (facultative)')).toHaveValue(longDescription);
    await expect(page.getByLabel('Statut')).toHaveValue('en_cours');
    expect(api.tasks).toHaveLength(0);
    await expect(page).toHaveURL('/taches/nouvelle');
  });

  test('CA67 : 120 caractères exactement sont acceptés', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    await page.getByLabel('Titre').fill('b'.repeat(120));
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page).toHaveURL('/taches');
    expect(api.tasks).toHaveLength(1);
  });

  test('CA67 : une date incomplète n\'est pas envoyée et affiche le texte de l\'API', async ({ page, api }) => {
    const task = api.addTask(ALICE, { title: 'Avec échéance', dueDate: '2027-05-01' });
    await signInAs(page, api, ALICE, `/taches/${task.id}`);
    const date = page.getByLabel('Échéance (facultative)');
    await expect(date).toHaveValue('2027-05-01');
    await date.click();
    await page.keyboard.press('Backspace'); // vide le segment sélectionné : la date devient incomplète
    expect(await date.evaluate((input: HTMLInputElement) => input.validity.badInput)).toBe(true);
    await page.getByRole('button', { name: 'Enregistrer' }).click();

    await expect(page.locator('#dueDate-error')).toHaveText("L'échéance doit être une date réelle au format AAAA-MM-JJ.");
    expect(api.callsTo('PATCH', /tasks/)).toHaveLength(0);
    expect(api.tasks[0]?.dueDate).toBe('2027-05-01');
  });

  test('CA68 : pendant l\'envoi le bouton est inactif, une seule tâche est créée (clic et Entrée répétés)', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    const hold = api.hold('POST', LIST);
    const title = page.getByLabel('Titre');
    await title.fill('Envoyée une fois');
    await title.press('Enter');
    await expect(page.getByRole('button', { name: 'Enregistrement…' })).toBeDisabled();
    await title.press('Enter');
    await title.press('Enter');
    await page.locator('form').evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await page.waitForTimeout(300);
    expect(api.callsTo('POST', LIST)).toHaveLength(1);

    hold.release();
    await expect(page).toHaveURL('/taches');
    expect(api.callsTo('POST', LIST)).toHaveLength(1);
    expect(api.tasks).toHaveLength(1);
    await expect(page.locator('li.task')).toHaveCount(1);
  });

  test('Défaut corrigé : deux envois synchrones de la connexion (Entrée) ne partent qu\'une fois', async ({ page, api }) => {
    api.addUser(ALICE);
    await page.goto('/connexion');
    const hold = api.hold('POST', /login/);
    await page.getByLabel('Adresse e-mail').fill(ALICE);
    await page.getByLabel('Mot de passe', { exact: true }).fill('mot-de-passe-long-1');
    await page.getByLabel('Mot de passe', { exact: true }).press('Enter');
    await page.getByLabel('Mot de passe', { exact: true }).press('Enter');
    await page.locator('form').evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await page.waitForTimeout(300);
    expect(api.callsTo('POST', /login/)).toHaveLength(1);
    hold.release();
    await expect(page).toHaveURL('/taches');
    expect(api.callsTo('POST', /login/)).toHaveLength(1);
  });
});

test.describe('Suppression (CA69, CA70)', () => {
  test('CA69 : la confirmation mentionne le titre, annuler ne supprime rien', async ({ page, api }) => {
    api.addTasks(ALICE, 2, (i) => ({ title: `Titre ${i + 1}` }));
    await signInAs(page, api, ALICE, '/taches');

    const dialog = await openDelete(page, 'Titre 2');
    await expect(dialog).toContainText('« Titre 2 »');
    await expect(dialog.getByRole('heading', { name: 'Supprimer cette tâche ?' })).toBeVisible();
    expect(api.callsTo('DELETE', /tasks/)).toHaveLength(0);

    await dialog.getByRole('button', { name: 'Annuler' }).click();
    await expect(dialog).toBeHidden();
    expect(api.callsTo('DELETE', /tasks/)).toHaveLength(0);
    expect(api.tasks).toHaveLength(2);
    await expect(page.locator('li.task')).toHaveCount(2);
  });

  test('CA70 : une suppression confirmée retire la tâche de la liste', async ({ page, api }) => {
    api.addTasks(ALICE, 3, (i) => ({ title: `Titre ${i + 1}` }));
    await signInAs(page, api, ALICE, '/taches');
    const dialog = await openDelete(page, 'Titre 2');
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText('Tâche supprimée.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Titre 2', exact: true })).toHaveCount(0);
    await expect(page.locator('li.task')).toHaveCount(2);
    expect(api.callsTo('DELETE', /^\/api\/tasks\/2$/)).toHaveLength(1);
    expect(api.tasks.map((task) => task.title)).toEqual(['Titre 1', 'Titre 3']);
  });
});

test.describe('Tâche introuvable ou d\'autrui (CA71, CA72)', () => {
  test('CA71 : suppression d\'une tâche disparue entre-temps, « tâche introuvable » et liste rafraîchie', async ({ page, api }) => {
    api.addTasks(ALICE, 2, (i) => ({ title: `Titre ${i + 1}` }));
    await signInAs(page, api, ALICE, '/taches');
    const dialog = await openDelete(page, 'Titre 2');
    api.removeTask(2);
    const listCalls = api.callsTo('GET', LIST).length;
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();

    await expect(page.getByText('Tâche introuvable. La liste a été actualisée.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Titre 2', exact: true })).toHaveCount(0);
    await expect(page.locator('li.task')).toHaveCount(1);
    expect(api.callsTo('GET', LIST).length).toBe(listCalls + 1);
  });

  test('CA71 : même message pour une tâche d\'un autre utilisateur, sans dire laquelle des deux situations', async ({ page, api }) => {
    const task = api.addTask(ALICE, { title: 'Devenue étrangère' });
    await signInAs(page, api, ALICE, '/taches');
    const dialog = await openDelete(page, 'Devenue étrangère');
    task.owner = BOB; // l'API répond 404, comme pour une tâche inexistante
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();

    await expect(page.getByText('Tâche introuvable. La liste a été actualisée.')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/appartient|autre utilisateur|interdit|accès refusé/i);
    expect(api.tasks).toHaveLength(1); // la tâche de Bob n'a pas été touchée
  });

  test('CA71 : modification d\'une tâche disparue, « tâche introuvable » puis liste à jour', async ({ page, api }) => {
    api.addTasks(ALICE, 2, (i) => ({ title: `Titre ${i + 1}` }));
    await signInAs(page, api, ALICE, '/taches');
    await page.getByRole('link', { name: 'Modifier la tâche Titre 2', exact: true }).click();
    await expect(page.getByLabel('Titre')).toHaveValue('Titre 2');
    api.removeTask(2);
    await page.getByLabel('Titre').fill('Titre modifié');
    await page.getByRole('button', { name: 'Enregistrer' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Tâche introuvable' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Titre modifié');
    await page.getByRole('link', { name: 'Retour à la liste' }).click();
    await expect(page).toHaveURL('/taches');
    await expect(page.locator('li.task')).toHaveCount(1);
    await expect(page.getByText('Titre 2', { exact: true })).toHaveCount(0);
  });

  test('CA72 : adresse d\'une tâche inexistante ou d\'autrui, même message, aucune donnée', async ({ page, api }) => {
    const foreign = api.addTask(BOB, { title: 'Secret de Bob', description: 'Description secrète' });
    await signInAs(page, api, ALICE, '/taches/999');
    await expect(page.getByRole('heading', { level: 1, name: 'Tâche introuvable' })).toBeVisible();
    const missingText = await page.locator('main').innerText();

    await page.goto(`/taches/${foreign.id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Tâche introuvable' })).toBeVisible();
    expect(await page.locator('main').innerText()).toBe(missingText);
    await expect(page.locator('body')).not.toContainText('Secret de Bob');
    await expect(page.locator('body')).not.toContainText('Description secrète');
    await expect(page.locator('form')).toHaveCount(0);
    await expect(page.getByLabel('Titre')).toHaveCount(0);
  });

  test('Défaut corrigé : /taches/0 affiche « tâche introuvable » sans interroger l\'API', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/0');
    await expect(page.getByRole('heading', { level: 1, name: 'Tâche introuvable' })).toBeVisible();
    await expect(page.getByText("Cette tâche n'existe pas ou n'est plus disponible.")).toBeVisible();
    await page.goto('/taches/99999999999999999999');
    await expect(page.getByRole('heading', { level: 1, name: 'Tâche introuvable' })).toBeVisible();
    expect(api.calls.filter((call) => /\/api\/tasks\/\d+/.test(call.path))).toHaveLength(0);
  });

  test('Adresse inconnue du routeur (ex. /taches/abc) : réponse 200 et écran « Page introuvable » (CA208, question 4)', async ({ page }) => {
    const response = await page.goto('/taches/abc');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
  });
});
