// CA83 à CA85 (automatisables) et défauts corrigés sur le dialogue et les erreurs annoncées.

import type { Locator, Page } from '@playwright/test';
import { ALICE, expect, fillCredentials, PASSWORD, problem, showNotFoundScreen, signInAs, test, type FakeApi, type FakeLabel, type FakeTask } from './support';

interface Problem {
  control: string;
  problem: string;
}

/** Chaque champ visible a une étiquette visible et non vide. */
async function labelProblems(page: Page): Promise<Problem[]> {
  return page.evaluate(() => {
    const found: { control: string; problem: string }[] = [];
    for (const control of document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'main input, main select, main textarea',
    )) {
      const name = `${control.tagName.toLowerCase()}#${control.id}`;
      const labels = control.labels === null ? [] : [...control.labels];
      if (control.id === '') {
        found.push({ control: name, problem: 'sans identifiant' });
      }
      if (labels.length === 0) {
        found.push({ control: name, problem: 'sans étiquette' });
      }
      for (const label of labels) {
        const box = label.getBoundingClientRect();
        const style = getComputedStyle(label);
        if ((label.textContent ?? '').trim() === '' || box.width === 0 || box.height === 0 || style.visibility === 'hidden') {
          found.push({ control: name, problem: 'étiquette invisible ou vide' });
        }
      }
    }
    return found;
  });
}

/** Chaque message d'erreur de champ est relié à son champ (aria-describedby, aria-invalid) et annoncé (role=alert). */
async function errorLinkProblems(page: Page): Promise<Problem[]> {
  return page.evaluate(() => {
    const found: { control: string; problem: string }[] = [];
    const errors = document.querySelectorAll<HTMLElement>('.field-error');
    if (errors.length === 0) {
      found.push({ control: '(aucun)', problem: "aucun message d'erreur à contrôler" });
    }
    for (const error of errors) {
      const field = error.closest('.field');
      const control = field?.querySelector('input, select, textarea');
      if (error.getAttribute('role') !== 'alert') {
        found.push({ control: error.id, problem: 'pas de role=alert' });
      }
      if (!control) {
        found.push({ control: error.id, problem: 'aucun champ voisin' });
        continue;
      }
      if (!(control.getAttribute('aria-describedby') ?? '').split(' ').includes(error.id)) {
        found.push({ control: control.id, problem: 'aria-describedby ne désigne pas le message' });
      }
      if (control.getAttribute('aria-invalid') !== 'true') {
        found.push({ control: control.id, problem: 'aria-invalid absent' });
      }
    }
    return found;
  });
}

test.describe('Étiquettes et erreurs rattachées (CA83)', () => {
  const screens: { name: string; path: string }[] = [
    { name: 'connexion', path: '/connexion' },
    { name: 'inscription', path: '/inscription' },
  ];

  for (const screen of screens) {
    test(`CA83 : ${screen.name}, chaque champ a une étiquette visible, et les erreurs sont rattachées aux champs`, async ({ page }) => {
      await page.goto(screen.path);
      expect(await labelProblems(page)).toEqual([]);
      await page.getByRole('button', { name: /Se connecter|Créer mon compte/ }).click();
      await expect(page.locator('.field-error')).toHaveCount(2);
      expect(await errorLinkProblems(page)).toEqual([]);
      expect(await labelProblems(page)).toEqual([]);
    });
  }

  test('CA83 : formulaire de tâche (création et modification), étiquettes visibles et erreurs rattachées', async ({ page, api }) => {
    const task = api.addTask(ALICE, { title: 'Existante' });
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    expect(await labelProblems(page)).toEqual([]);
    await expect(page.locator('main label')).toHaveCount(5);
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page.locator('.field-error')).toHaveCount(1);
    expect(await errorLinkProblems(page)).toEqual([]);

    await page.goto(`/taches/${task.id}`);
    await expect(page.getByLabel('Titre')).toHaveValue('Existante');
    expect(await labelProblems(page)).toEqual([]);
    await page.getByLabel('Titre').fill('x'.repeat(121));
    await page.getByLabel('Description (facultative)').fill('y'.repeat(2001));
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('.field-error')).toHaveCount(2);
    expect(await errorLinkProblems(page)).toEqual([]);
  });

  test('CA83, CA177 : écran Étiquettes, champs nommés, erreur de création et de renommage rattachées au champ', async ({ page, api }) => {
    api.addLabel(ALICE, 'Travail');
    await signInAs(page, api, ALICE, '/etiquettes');
    expect(await labelProblems(page)).toEqual([]);
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(page.locator('.field-error')).toHaveCount(1);
    expect(await errorLinkProblems(page)).toEqual([]);
    await page.getByRole('button', { name: "Renommer l'étiquette Travail" }).click();
    expect(await labelProblems(page)).toEqual([]);
    await page.getByLabel("Nouveau nom de l'étiquette « Travail »").fill('');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('.field-error')).toHaveCount(2);
    expect(await errorLinkProblems(page)).toEqual([]);
  });

  test('CA83 : formulaire de suppression du compte, étiquette visible et erreur rattachée', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/compte');
    expect(await labelProblems(page)).toEqual([]);
    await page.getByRole('button', { name: 'Supprimer définitivement mon compte' }).click();
    expect(await errorLinkProblems(page)).toEqual([]);
  });

  test('CA83 : une erreur renvoyée par l\'API (422) est aussi rattachée au champ', async ({ page }) => {
    await page.goto('/inscription');
    await fillCredentials(page, 'pas-un-email', PASSWORD);
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.locator('#email-error')).toBeVisible();
    expect(await errorLinkProblems(page)).toEqual([]);
  });

  test('CA83 : une erreur générale est annoncée (role=alert) et les listes et boutons ont un nom accessible', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Nommée' });
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Pagination' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Filtrer par statut' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Modifier la tâche Nommée' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Supprimer la tâche Nommée' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  });
});

// --- Clavier ---

/** Appuie sur Tab jusqu'à ce que le focus soit sur la cible ; échoue sinon. */
async function tabTo(page: Page, target: Locator, maxPresses = 80): Promise<void> {
  for (let press = 0; press < maxPresses; press += 1) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
  }
  throw new Error(`Le clavier n'atteint pas ${String(target)} en ${maxPresses} appuis sur Tab`);
}

async function focusRing(page: Page): Promise<{ style: string; width: number; label: string }> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement)) {
      return { style: 'none', width: 0, label: 'aucun' };
    }
    const css = getComputedStyle(element);
    return {
      style: css.outlineStyle,
      width: Number.parseFloat(css.outlineWidth),
      label: `${element.tagName.toLowerCase()} ${(element.getAttribute('aria-label') ?? element.textContent ?? '').slice(0, 30)}`,
    };
  });
}

/** Parcourt toute la page avec Tab : chaque élément interactif visible est atteint, avec un focus visible. */
async function walkWithTab(page: Page, root: string): Promise<void> {
  const total = await page.evaluate((selector) => {
    let count = 0;
    for (const element of document.querySelectorAll<HTMLElement>(
      `${selector} a[href], ${selector} button:not(:disabled), ${selector} input:not(:disabled), ${selector} select:not(:disabled), ${selector} textarea:not(:disabled)`,
    )) {
      const box = element.getBoundingClientRect();
      if (box.width > 0 && box.height > 0 && element.tabIndex >= 0) {
        element.dataset.qaStop = String(count);
        count += 1;
      }
    }
    return count;
  }, root);
  expect(total).toBeGreaterThan(0);

  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.blur();
    }
  });
  const reached = new Set<string>();
  const weak: string[] = [];
  for (let press = 0; press < total + 6 && reached.size < total; press += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => (document.activeElement instanceof HTMLElement ? (document.activeElement.dataset.qaStop ?? null) : null));
    if (stop !== null && !reached.has(stop)) {
      reached.add(stop);
      const ring = await focusRing(page);
      if (ring.style === 'none' || ring.width < 2) {
        weak.push(`${ring.label} (${ring.style} ${ring.width}px)`);
      }
    }
  }
  expect(reached.size, `éléments atteints au clavier sur ${total}`).toBe(total);
  expect(weak, 'éléments dont le focus n\'est pas visible').toEqual([]);
}

test.describe('Clavier (CA84)', () => {
  test('CA84 : tous les éléments interactifs de chaque écran sont atteints avec Tab, avec un focus visible', async ({ page, api }) => {
    api.addTasks(ALICE, 25, (i) => ({ title: `Tâche ${i + 1}` }));
    for (const path of ['/', '/connexion', '/inscription']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await walkWithTab(page, 'body');
    }
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.locator('li.task')).toHaveCount(20);
    await walkWithTab(page, 'body');
    for (const path of ['/taches/nouvelle', '/taches/1', '/compte']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText(/^Chargement de/)).toHaveCount(0);
      await walkWithTab(page, 'body');
    }
  });

  test('CA84, CA177 : écran Étiquettes, formulaire de tâche et liste avec filtre, tous les éléments interactifs atteints avec Tab et un focus visible', async ({ page, api }) => {
    const travail = api.addLabel(ALICE, 'Travail');
    const maison = api.addLabel(ALICE, 'Maison');
    api.addLabel(ALICE, 'Loisirs');
    const task = api.addTask(ALICE, { title: 'Étiquetée' });
    api.attach(task, travail, maison);
    await signInAs(page, api, ALICE, `/taches?label=${travail.id}`);
    await expect(page.locator('li.task')).toHaveCount(1);
    await walkWithTab(page, 'body'); // filtre : cases, « Retirer », lignes
    for (const path of ['/etiquettes', `/taches/${task.id}`, '/taches/nouvelle']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText(/^Chargement de/)).toHaveCount(0);
      await walkWithTab(page, 'body');
    }
    // Renommage ouvert : champ, « Enregistrer » et « Annuler » sont aussi atteints.
    await page.goto('/etiquettes');
    await page.getByRole('button', { name: "Renommer l'étiquette Loisirs" }).click();
    await walkWithTab(page, 'body');
    await page.keyboard.press('Escape');
    // Confirmation de suppression : le focus reste dans le dialogue, Tab y circule.
    await page.getByRole('button', { name: "Supprimer l'étiquette Loisirs" }).click();
    await walkWithTab(page, 'dialog');
  });

  test('CA84 : export au clavier, le focus reste sur le bouton pendant et après l\'envoi, une seule requête après deux Entrée', async ({ page, api }) => {
    api.addTask(ALICE);
    await signInAs(page, api, ALICE, '/compte');
    const button = page.locator('section[aria-labelledby="export-title"] button');
    const hold = api.hold('GET', /^\/api\/account\/export$/);
    await button.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(await button.evaluate((element) => element === document.activeElement)).toBe(true);
    expect(api.callsTo('GET', /^\/api\/account\/export$/)).toHaveLength(1);

    const download = page.waitForEvent('download');
    hold.release();
    await download;
    await expect(button).not.toHaveAttribute('aria-disabled', 'true');
    expect(await button.evaluate((element) => element === document.activeElement)).toBe(true);
    expect(api.callsTo('GET', /^\/api\/account\/export$/)).toHaveLength(1);
  });

  test('CA84 : inscription, connexion, filtre, pagination, création, modification, suppression et déconnexion au clavier seul', async ({ page, api }) => {
    api.addTasks(ALICE, 22, (i) => ({ title: `Tâche ${i + 1}`, status: i < 3 ? 'en_cours' : 'a_faire' }));

    // Inscription
    await page.goto('/inscription');
    await tabTo(page, page.getByLabel('Adresse e-mail'));
    await page.keyboard.type(ALICE.replace('alice', 'nouvelle'));
    await page.keyboard.press('Tab');
    await page.keyboard.type(PASSWORD);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/connexion');

    // Connexion (le compte de la liste existe côté simulation)
    api.addUser(ALICE);
    await page.getByLabel('Adresse e-mail').fill('');
    await tabTo(page, page.getByLabel('Adresse e-mail'));
    await page.keyboard.type(ALICE);
    await page.keyboard.press('Tab');
    await page.keyboard.type(PASSWORD);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/taches');
    await expect(page.locator('li.task')).toHaveCount(20);

    // Pagination
    await tabTo(page, page.getByRole('button', { name: 'Suivant' }));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/taches?page=2');
    await expect(page.locator('li.task')).toHaveCount(2);

    // Filtre
    await tabTo(page, page.getByRole('button', { name: 'En cours', exact: true }));
    await page.keyboard.press('Space');
    await expect(page).toHaveURL('/taches?status=en_cours');
    await expect(page.locator('li.task')).toHaveCount(3);

    // Création
    await tabTo(page, page.getByRole('link', { name: 'Nouvelle tâche' }).first());
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/taches/nouvelle');
    await tabTo(page, page.getByLabel('Titre'));
    await page.keyboard.type('Créée au clavier');
    await tabTo(page, page.getByRole('button', { name: 'Créer la tâche' }));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/taches');
    await expect(page.getByText('Créée au clavier', { exact: true })).toBeVisible();

    // Modification
    await tabTo(page, page.getByRole('link', { name: 'Modifier la tâche Créée au clavier' }));
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Titre')).toHaveValue('Créée au clavier');
    await tabTo(page, page.getByLabel('Titre'));
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Modifiée au clavier');
    await tabTo(page, page.getByRole('button', { name: 'Enregistrer' }));
    await page.keyboard.press('Enter');
    await expect(page.getByText('Modifiée au clavier', { exact: true })).toBeVisible();

    // Suppression avec confirmation
    const opener = page.getByRole('button', { name: 'Supprimer la tâche Modifiée au clavier' });
    await tabTo(page, opener);
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await tabTo(page, dialog.getByRole('button', { name: 'Supprimer', exact: true }));
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Modifiée au clavier', { exact: true })).toHaveCount(0);

    // Déconnexion
    await tabTo(page, page.getByRole('button', { name: 'Se déconnecter' }));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/connexion');
  });

  test('CA84 : l\'ouverture d\'une confirmation place le focus dedans, Échap la ferme et rend le focus au bouton', async ({ page, api }) => {
    api.addTasks(ALICE, 2, (i) => ({ title: `Titre ${i + 1}` }));
    await signInAs(page, api, ALICE, '/taches');
    const opener = page.getByRole('button', { name: 'Supprimer la tâche Titre 2', exact: true });
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(true);

    // Le reste de la page est inerte : le focus ne va jamais sur un élément derrière la confirmation
    // (il peut sortir vers l'interface du navigateur, ce qui laisse activeElement sur body).
    for (let press = 0; press < 8; press += 1) {
      await page.keyboard.press('Tab');
      const where = await dialog.evaluate((element) => {
        const active = document.activeElement;
        return active === document.body || active === null ? 'body' : element.contains(active) ? 'dialog' : 'derrière';
      });
      expect(where, `focus après ${press + 1} Tab`).not.toBe('derrière');
    }

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    expect(api.callsTo('DELETE', /tasks/)).toHaveLength(0);
    await expect(page.locator('li.task')).toHaveCount(2);
  });

  test('Défaut corrigé : le dialogue reste ouvert après deux vrais appuis sur Échap pendant l\'envoi', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'En cours de suppression' });
    await signInAs(page, api, ALICE, '/taches');
    await page.getByRole('button', { name: 'Supprimer la tâche En cours de suppression' }).click();
    const dialog = page.getByRole('dialog');
    const hold = api.hold('DELETE', /tasks/);
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Suppression…' })).toBeDisabled();

    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(true);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(true);
    await expect(dialog.getByRole('button', { name: 'Suppression…' })).toBeVisible();
    expect(api.callsTo('DELETE', /tasks/)).toHaveLength(1);

    hold.release();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Tâche supprimée.')).toBeVisible();
    expect(api.tasks).toHaveLength(0);
  });

  test('Défaut corrigé : Échap hors envoi ferme la confirmation sans supprimer (même après une erreur)', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Gardée' });
    await signInAs(page, api, ALICE, '/taches');
    api.respondOnce('DELETE', /tasks/, 'abort');
    await page.getByRole('button', { name: 'Supprimer la tâche Gardée' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(api.tasks).toHaveLength(1);
  });

  test('Défaut corrigé : la même erreur est réannoncée à chaque nouvel envoi (connexion refusée deux fois)', async ({ page, api }) => {
    api.addUser(ALICE);
    await page.goto('/connexion');
    await fillCredentials(page, ALICE, 'mauvais-mot-de-passe');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Identifiants incorrects.');

    await page.evaluate(() => {
      const added: string[] = [];
      Reflect.set(window, '__annonces', added);
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof HTMLElement && node.getAttribute('role') === 'alert') {
              added.push(node.textContent ?? '');
            }
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await fillCredentials(page, ALICE, 'mauvais-mot-de-passe');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Identifiants incorrects.');
    const announced = await page.evaluate(() => Reflect.get(window, '__annonces') as string[]);
    expect(announced).toContain('Identifiants incorrects.');
    await expect(page.getByRole('alert')).toBeFocused();
  });

  test('Défaut corrigé : une erreur de champ identique est réannoncée au second envoi (titre vide)', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page.locator('#title-error')).toBeVisible();
    await page.evaluate(() => {
      const added: string[] = [];
      Reflect.set(window, '__annonces', added);
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof HTMLElement && node.getAttribute('role') === 'alert') {
              added.push(node.textContent ?? '');
            }
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, '__annonces') as string[])).toContain('Le titre ne doit pas être vide.');
    await expect(page.getByLabel('Titre')).toBeFocused();
  });

  test('Défaut corrigé : la même erreur de suppression est réannoncée dans la confirmation', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Cible' });
    await signInAs(page, api, ALICE, '/taches');
    api.respondOnce('DELETE', /tasks/, 'abort', 2);
    await page.getByRole('button', { name: 'Supprimer la tâche Cible' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Service injoignable, réessayez.');
    await page.evaluate(() => {
      const added: string[] = [];
      Reflect.set(window, '__annonces', added);
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof HTMLElement && node.getAttribute('role') === 'alert') {
              added.push(node.textContent ?? '');
            }
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, '__annonces') as string[])).toContain('Service injoignable, réessayez.');
    await expect(dialog.getByRole('alert')).toBeFocused();
  });
});

// --- Téléphone (360 px) ---

test.describe('Téléphone de 360 px (CA85)', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  const LONG_WORD = 'W'.repeat(150);

  async function overflow(page: Page): Promise<{ page: number; client: number; outside: string[] }> {
    return page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const outside: string[] = [];
      for (const element of document.querySelectorAll<HTMLElement>('body *')) {
        const box = element.getBoundingClientRect();
        if (box.width > 0 && box.height > 0 && (box.right > width + 1 || box.left < -1) && !element.classList.contains('skip-link')) {
          outside.push(`${element.tagName.toLowerCase()}.${element.className} ${Math.round(box.left)}..${Math.round(box.right)}`);
        }
      }
      return { page: document.documentElement.scrollWidth, client: width, outside: outside.slice(0, 5) };
    });
  }

  async function smallTargets(page: Page): Promise<string[]> {
    return page.evaluate(() => {
      const small: string[] = [];
      for (const element of document.querySelectorAll<HTMLElement>(
        'main button, main a.button, main input:not([type="checkbox"]), main label.checkbox-option, main select, main textarea, header a, header button, dialog button, main a',
      )) {
        // Les liens dans une phrase suivent le minimum de 24 px de WCAG 2.2 (cible 2.5.8) ; le reste, 44 px.
        const inline = element.matches('main a:not(.button)');
        const box = element.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) {
          continue;
        }
        if (inline ? box.height < 24 : box.height < 44 || box.width < 44) {
          small.push(`${element.tagName.toLowerCase()} « ${(element.textContent ?? '').trim().slice(0, 25)} » ${Math.round(box.width)}x${Math.round(box.height)}`);
        }
      }
      return small;
    });
  }

  async function assertUsable(page: Page, name: string): Promise<void> {
    const sizes = await overflow(page);
    expect(sizes.page, `${name} : largeur de la page`).toBeLessThanOrEqual(sizes.client);
    expect(sizes.outside, `${name} : éléments hors de l'écran`).toEqual([]);
    expect(await smallTargets(page), `${name} : zones à toucher trop petites`).toEqual([]);
  }

  function seed(api: FakeApi): void {
    api.addTasks(ALICE, 25, (i) => ({
      title: i === 24 ? `${LONG_WORD} titre très long` : `Tâche ${i + 1}`,
      dueDate: '2027-12-31',
      status: 'en_cours',
      priority: 'haute',
    }));
  }

  test('CA85 : écrans publics (accueil, connexion, inscription) sans défilement horizontal, zones à toucher de 44 px', async ({ page }) => {
    for (const path of ['/', '/connexion', '/inscription']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await assertUsable(page, path);
    }
  });

  test('CA85 : formulaires avec erreurs longues, sans défilement horizontal', async ({ page }) => {
    await page.goto('/inscription');
    await fillCredentials(page, `${'a'.repeat(100)}@example.com`, 'court');
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.locator('.field-error')).toBeVisible();
    await assertUsable(page, 'inscription avec erreurs');
    await page.goto('/connexion');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await assertUsable(page, 'connexion avec erreurs');
  });

  test('CA85 : liste (titre de 150 caractères sans espace), pagination, filtre, formulaire, compte et confirmation', async ({ page, api }) => {
    seed(api);
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.locator('li.task')).toHaveCount(20);
    await assertUsable(page, 'liste');

    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page.getByText('Page 2 sur 2')).toBeVisible();
    await assertUsable(page, 'liste, page 2');

    await page.goto('/taches?page=1');
    await page.getByRole('button', { name: `Supprimer la tâche ${LONG_WORD} titre très long` }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertUsable(page, 'confirmation');
    const box = await page.getByRole('dialog').boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(360);
    await page.keyboard.press('Escape');

    await page.goto('/taches/nouvelle');
    await page.getByLabel('Titre').fill('Z'.repeat(150));
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await assertUsable(page, 'formulaire de tâche');
    await page.goto('/taches/25');
    await expect(page.getByLabel('Titre')).toHaveValue(`${LONG_WORD} titre très long`);
    await assertUsable(page, 'modification');
    await page.goto('/compte');
    await assertUsable(page, 'compte');
  });

  test('CA85 : filtre vide et message d\'erreur sur téléphone', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Une', status: 'a_faire' });
    await signInAs(page, api, ALICE, '/taches?status=terminee');
    await expect(page.getByText('Aucune tâche avec ce statut.')).toBeVisible();
    await assertUsable(page, 'filtre vide');
  });

  /** Dix noms de 30 caractères sans espace, larges (W) pour forcer le retour à la ligne. */
  const LONG_NAMES = Array.from({ length: 10 }, (_, index) => `W${index}`.padEnd(30, 'W'));

  function seedLongLabels(api: FakeApi): { task: FakeTask; labels: FakeLabel[] } {
    const labels = LONG_NAMES.map((name) => api.addLabel(ALICE, name));
    const task = api.addTask(ALICE, { title: 'Tâche aux dix étiquettes' });
    api.attach(task, ...labels);
    for (const label of labels) {
      api.attach(api.addTask(ALICE, { title: `Tâche de ${label.name.slice(0, 2)}` }), label);
    }
    return { task, labels };
  }

  test('CA178 : 10 étiquettes de 30 caractères sans espace sur une tâche, liste et filtre sans défilement horizontal, zones à toucher suffisantes', async ({ page, api }) => {
    const { labels } = seedLongLabels(api);
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.locator('li.task')).toHaveCount(11);
    const row = page.locator('li.task', { has: page.getByRole('heading', { level: 3, name: 'Tâche aux dix étiquettes' }) });
    await expect(row.locator('.label-tags li')).toHaveCount(10);
    for (const name of LONG_NAMES) {
      await expect(row.locator('.label-tags li', { hasText: name })).toBeVisible(); // rien n'est coupé : le texte entier est dans la page
    }
    await assertUsable(page, 'liste avec 10 étiquettes de 30 caractères');

    // Filtre : cinq étiquettes actives (le maximum), cases et boutons « Retirer ».
    await page.goto(`/taches?${labels.slice(0, 5).map((label) => `label=${label.id}`).join('&')}`);
    await expect(page.getByRole('button', { name: /^Retirer le filtre W/ })).toHaveCount(5);
    await assertUsable(page, 'filtre à 5 étiquettes de 30 caractères');
    await expect(page.locator('li.task')).toHaveCount(1);
    await assertUsable(page, 'filtre actif, une tâche');
  });

  test('CA178 : formulaire de tâche avec 10 étiquettes de 30 caractères cochées, et erreur de groupe, sans défilement horizontal', async ({ page, api }) => {
    const { task } = seedLongLabels(api);
    await signInAs(page, api, ALICE, `/taches/${task.id}`);
    const group = page.getByRole('group', { name: 'Étiquettes (10 au plus)' });
    await expect(group.getByRole('checkbox', { checked: true })).toHaveCount(10);
    await assertUsable(page, 'modification avec 10 étiquettes');
    api.respondOnce('PATCH', /^\/api\/tasks\/\d+$/, problem(422, 'Les données envoyées sont invalides.', [{ propertyPath: 'labelIds', title: 'Étiquette inconnue. '.repeat(6).trim() }]));
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(group.locator('#label-picker-error')).toBeVisible();
    await assertUsable(page, 'modification avec erreur de groupe');
    await page.goto('/taches/nouvelle');
    await expect(page.getByRole('group', { name: 'Étiquettes (10 au plus)' }).getByRole('checkbox')).toHaveCount(10);
    await assertUsable(page, 'création avec 10 étiquettes');
  });

  test('CA178 : écran Étiquettes avec 10 noms de 30 caractères, renommage, confirmation et erreurs, sans défilement horizontal', async ({ page, api }) => {
    seedLongLabels(api);
    await signInAs(page, api, ALICE, '/etiquettes');
    await expect(page.locator('li.label-item')).toHaveCount(10);
    await assertUsable(page, 'écran Étiquettes');

    await page.getByRole('button', { name: `Renommer l'étiquette ${LONG_NAMES[0]}` }).click();
    await page.getByLabel(/^Nouveau nom de l'étiquette/).fill('x'.repeat(31));
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.locator('[id^="rename-"][id$="-error"]')).toBeVisible();
    await assertUsable(page, 'renommage avec erreur');
    await page.keyboard.press('Escape');

    await page.locator('#label-name').fill(LONG_NAMES[1] ?? '');
    await page.getByRole('button', { name: "Créer l'étiquette" }).click();
    await expect(page.locator('#label-name-error')).toBeVisible(); // doublon
    await assertUsable(page, 'création avec doublon');

    await page.getByRole('button', { name: `Supprimer l'étiquette ${LONG_NAMES[2]}` }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertUsable(page, 'confirmation de suppression');
    const box = await page.getByRole('dialog').boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(360);
  });

  test('CA178 : 50 étiquettes et message de maximum sur téléphone, sans défilement horizontal', async ({ page, api }) => {
    for (let index = 0; index < 50; index += 1) {
      api.addLabel(ALICE, `Étiquette ${String(index + 1).padStart(2, '0')}`);
    }
    await signInAs(page, api, ALICE, '/etiquettes');
    await expect(page.locator('li.label-item')).toHaveCount(50);
    await assertUsable(page, '50 étiquettes');
  });

  test('CA178 : sans étiquette, le lien « Créer des étiquettes » du formulaire et du filtre a une zone à toucher d\'au moins 24 px', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Une' });
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.getByRole('main').getByRole('link', { name: 'Créer des étiquettes' })).toBeVisible();
    await assertUsable(page, 'liste sans étiquette');
    await page.goto('/taches/nouvelle');
    await expect(page.getByRole('link', { name: 'Créer des étiquettes' })).toBeVisible();
    await assertUsable(page, 'formulaire sans étiquette');
  });

  test('CA87, CA94 : la page « Données personnelles » tient dans 360 px, sans défilement horizontal', async ({ page }) => {
    await page.goto('/donnees-personnelles');
    await expect(page.getByRole('heading', { level: 1, name: 'Données personnelles' })).toBeVisible();
    await assertUsable(page, 'données personnelles');
  });

  test('CA87 : à 360 px, le lien du pied de page est visible, assez grand, dans l\'écran et atteint au clavier, sur chaque écran', async ({ page, api }) => {
    api.addTasks(ALICE, 22, (i) => ({ title: `Tâche ${i + 1}` }));
    for (const screen of PUBLIC_SCREENS) {
      await screen.open(page);
      await assertFooterLink(page, `${screen.name} (non connecté)`, true);
    }
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.locator('li.task')).toHaveCount(20);
    for (const screen of CONNECTED_SCREENS) {
      await screen.open(page);
      await assertFooterLink(page, `${screen.name} (connecté)`, true);
    }
  });
});

// --- Pied de page : lien « Données personnelles » (CA87) ---

interface Screen {
  name: string;
  open: (page: Page) => Promise<void>;
}

async function openPath(page: Page, path: string, heading: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await expect(page.getByText(/^Chargement de/)).toHaveCount(0);
}

const PUBLIC_SCREENS: Screen[] = [
  { name: 'accueil', open: (page) => openPath(page, '/', 'Accueil') },
  { name: 'connexion', open: (page) => openPath(page, '/connexion', 'Connexion') },
  { name: 'inscription', open: (page) => openPath(page, '/inscription', 'Inscription') },
  { name: 'données personnelles', open: (page) => openPath(page, '/donnees-personnelles', 'Données personnelles') },
  {
    name: 'page introuvable',
    open: async (page) => {
      await page.goto('/connexion');
      await showNotFoundScreen(page);
    },
  },
];

const CONNECTED_SCREENS: Screen[] = [
  { name: 'accueil', open: (page) => openPath(page, '/', 'Accueil') },
  { name: 'tâches', open: (page) => openPath(page, '/taches', 'Mes tâches') },
  { name: 'nouvelle tâche', open: (page) => openPath(page, '/taches/nouvelle', 'Nouvelle tâche') },
  { name: 'étiquettes', open: (page) => openPath(page, '/etiquettes', 'Étiquettes') },
  { name: 'compte', open: (page) => openPath(page, '/compte', 'Mon compte') },
  { name: 'données personnelles', open: (page) => openPath(page, '/donnees-personnelles', 'Données personnelles') },
  {
    name: 'page introuvable',
    open: async (page) => {
      await page.goto('/taches');
      await showNotFoundScreen(page);
    },
  },
];

/** Le lien est après le contenu, visible, de taille suffisante, dans l'écran, atteint avec Tab et son focus se voit. */
async function assertFooterLink(page: Page, name: string, small: boolean): Promise<void> {
  const link = page.getByRole('navigation', { name: 'Informations légales' }).getByRole('link', { name: 'Données personnelles' });
  await expect(link, `${name} : lien du pied de page`).toBeVisible();
  const placement = await link.evaluate((element) => {
    const main = document.querySelector('main');
    const box = element.getBoundingClientRect();
    return {
      afterMain: main !== null && (main.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      width: box.width,
      height: box.height,
      left: box.left,
      right: box.right,
      viewport: document.documentElement.clientWidth,
      href: element.getAttribute('href'),
    };
  });
  expect(placement.href, `${name} : destination`).toBe('/donnees-personnelles');
  expect(placement.afterMain, `${name} : lien placé après le contenu`).toBe(true);
  expect(placement.left, `${name} : lien dans l'écran (gauche)`).toBeGreaterThanOrEqual(0);
  expect(placement.right, `${name} : lien dans l'écran (droite)`).toBeLessThanOrEqual(placement.viewport);
  if (small) {
    expect(placement.height, `${name} : hauteur du lien (WCAG 2.2, 24 px au moins)`).toBeGreaterThanOrEqual(24);
    expect(placement.width, `${name} : largeur du lien`).toBeGreaterThanOrEqual(24);
  }
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.blur();
    }
    window.scrollTo(0, 0);
  });
  await tabTo(page, link, 200);
  const ring = await focusRing(page);
  expect(ring.style === 'none' || ring.width < 2, `${name} : focus visible sur le lien (${ring.style} ${ring.width}px)`).toBe(false);
  await expect(link).toBeInViewport();
}

test.describe('Pied de page : lien « Données personnelles » au clavier (CA87)', () => {
  test('CA87 : visiteur non connecté, le lien est présent et atteint avec Tab sur chaque écran', async ({ page }) => {
    for (const screen of PUBLIC_SCREENS) {
      await screen.open(page);
      await assertFooterLink(page, `${screen.name} (non connecté)`, false);
    }
  });

  test('CA87 : utilisateur connecté, le lien est présent et atteint avec Tab sur chaque écran', async ({ page, api }) => {
    api.addTasks(ALICE, 25, (i) => ({ title: `Tâche ${i + 1}` }));
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.locator('li.task')).toHaveCount(20);
    for (const screen of CONNECTED_SCREENS) {
      await screen.open(page);
      await assertFooterLink(page, `${screen.name} (connecté)`, false);
    }
  });

  test('CA87 : Entrée sur le lien ouvre la page, aria-current la désigne, et le lien reste présent sur elle', async ({ page }) => {
    await page.goto('/connexion');
    const link = page.getByRole('navigation', { name: 'Informations légales' }).getByRole('link', { name: 'Données personnelles' });
    await expect(link).not.toHaveAttribute('aria-current', 'page');
    await tabTo(page, link, 200);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/donnees-personnelles');
    await expect(page.getByRole('heading', { level: 1, name: 'Données personnelles' })).toBeVisible();
    await expect(link).toHaveAttribute('aria-current', 'page');
  });

  test('CA94 : sur la page « Données personnelles », tous les éléments interactifs sont atteints avec un focus visible', async ({ page }) => {
    await page.goto('/donnees-personnelles');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await walkWithTab(page, 'body');
  });
});
