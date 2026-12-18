// Page « Données personnelles » (ADR 005, tâche 10) : CA86, CA88, CA93, CA94, CA105, CA118, CA130 et essai 8 (aucun cookie).

import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ALICE, API_ORIGIN, expect, FRONTEND_ORIGIN, showNotFoundScreen, signInAs, test } from './support';

const REGISTRY = resolve(import.meta.dirname, '../../../docs/registre-traitements.md');
const PRIVACY = '/donnees-personnelles';

/** Puces d'une section « ## titre » du registre, dans l'ordre (jusqu'au prochain titre de niveau 2). */
export function bulletsOf(markdown: string, heading: string): string[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`);
  if (start === -1) {
    throw new Error(`Section « ${heading} » absente du registre`);
  }
  const bullets: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) {
      break;
    }
    if (line.startsWith('- ')) {
      bullets.push(line.slice(2).trim());
    }
  }
  return bullets;
}

/** Texte rendu des <li> de la liste placée sous le titre h2 de la page. */
async function renderedBullets(page: Page, heading: string): Promise<string[]> {
  const section = page.locator('main section', { has: page.getByRole('heading', { level: 2, name: heading, exact: true }) });
  await expect(section).toHaveCount(1);
  return section.locator('li').evaluateAll((items) => items.map((item) => (item as HTMLElement).innerText.trim()));
}

test.describe('Page et registre (CA93, CA130)', () => {
  const registry = readFileSync(REGISTRY, 'utf8');

  for (const heading of ['Données traitées', 'Durées de conservation']) {
    test(`CA93, CA130 : « ${heading} » est identique dans le registre et sur la page, dans le même ordre`, async ({ page }) => {
      await page.goto(PRIVACY);
      const expected = bulletsOf(registry, heading);
      expect(expected.length, 'puces lues dans le registre').toBeGreaterThanOrEqual(5);
      expect(await renderedBullets(page, heading)).toEqual(expected);
    });
  }

  test('CA93 : le comparateur voit un écart (puce modifiée, retirée ou permutée)', () => {
    const base = bulletsOf(registry, 'Durées de conservation');
    const changed = registry.replace('Sauvegardes : aucune.', 'Sauvegardes : 30 jours.');
    expect(changed).not.toBe(registry);
    expect(bulletsOf(changed, 'Durées de conservation')).not.toEqual(base);
    const swapped = registry.replace('- Sauvegardes : aucune.\n- Fichier', '- Fichier').replace('- Compte et tâches', '- Sauvegardes : aucune.\n- Compte et tâches');
    expect(swapped).not.toBe(registry);
    expect(bulletsOf(swapped, 'Durées de conservation')).not.toEqual(base);
    expect(bulletsOf(registry.replace('- Fichier d\'export : non conservé par le service.\r\n', '').replace('- Fichier d\'export : non conservé par le service.\n', ''), 'Durées de conservation')).not.toEqual(base);
  });

  test('CA130 : le registre ne contient que des exemples fictifs (aucune adresse hors example.com)', () => {
    const emails = registry.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [];
    expect(emails.filter((email) => !email.endsWith('@example.com'))).toEqual([]);
  });
});

test.describe('Page « Données personnelles » (CA86, CA94)', () => {
  test('CA86 : visiteur non connecté, page en français, réponse 200, sans connexion ni appel d\'API', async ({ page, api }) => {
    const response = await page.goto(PRIVACY);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(PRIVACY);
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.getByRole('heading', { level: 1, name: 'Données personnelles' })).toBeVisible();
    for (const title of ['Responsable du traitement', 'Données traitées', 'Durées de conservation', 'Vos droits et le contact']) {
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    }
    await expect(page.getByText('À compléter par la cliente').first()).toBeVisible();
    expect(api.calls).toEqual([]);
    expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  });

  test('CA86 : une actualisation de la page reste sur la page, sans redirection vers la connexion', async ({ page }) => {
    await page.goto(PRIVACY);
    await page.reload();
    await expect(page).toHaveURL(PRIVACY);
    await expect(page.getByRole('heading', { level: 1, name: 'Données personnelles' })).toBeVisible();
  });

  test('CA86 : un utilisateur connecté voit la même page et reste connecté', async ({ page, api }) => {
    await signInAs(page, api, ALICE, PRIVACY);
    await expect(page.getByRole('heading', { level: 1, name: 'Données personnelles' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
  });

  test('CA94 : un seul h1, titres dans l\'ordre, listes nommées, aucune ressource extérieure ni image', async ({ page }) => {
    const origins = new Set<string>();
    page.on('request', (request) => origins.add(new URL(request.url()).origin));
    await page.goto(PRIVACY);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const levels = await page.locator('main h1, main h2, main h3').evaluateAll((items) => items.map((item) => Number(item.tagName.slice(1))));
    expect(levels[0]).toBe(1);
    for (let index = 1; index < levels.length; index += 1) {
      expect(levels[index]).toBeLessThanOrEqual((levels[index - 1] ?? 0) + 1);
    }
    expect(await page.locator('main img, main iframe, main script, main link').count()).toBe(0);
    expect([...origins].sort()).toEqual([FRONTEND_ORIGIN]); // la page seule : aucune autre origine, ni tierce ni API
  });
});

test.describe('Lien près de l\'inscription (CA88)', () => {
  test('CA88 : le texte et le lien sont visibles avant tout envoi, sans case à cocher, et mènent à la page', async ({ page, api }) => {
    await page.goto('/inscription');
    const link = page.getByRole('main').getByRole('link', { name: 'Données personnelles' });
    await expect(link).toBeVisible();
    await expect(page.locator('main input[type="checkbox"]')).toHaveCount(0);
    expect(api.calls).toEqual([]);

    // Placé après le formulaire, tout près du bouton d'inscription.
    const button = await page.getByRole('button', { name: 'Créer mon compte' }).boundingBox();
    const target = await link.boundingBox();
    expect(button).not.toBeNull();
    expect(target).not.toBeNull();
    expect((target?.y ?? 0) - ((button?.y ?? 0) + (button?.height ?? 0)), 'distance verticale bouton / lien (px)').toBeLessThan(120);
    expect((target?.y ?? 0) - ((button?.y ?? 0) + (button?.height ?? 0))).toBeGreaterThan(0);

    await link.click();
    await expect(page).toHaveURL(PRIVACY);
    await expect(page.getByRole('heading', { level: 1, name: 'Données personnelles' })).toBeVisible();
    expect(api.calls).toEqual([]);
  });
});

test.describe('Écran de suppression du compte (CA105)', () => {
  test('CA105 : il annonce la disparition des copies techniques sous 24 heures et renvoie vers la page', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/compte');
    const section = page.locator('main section', { has: page.getByRole('heading', { level: 2, name: 'Supprimer mon compte' }) });
    await expect(section).toContainText('compteurs de limitation');
    await expect(section).toContainText('24 heures');
    await expect(section).toContainText('Aucune sauvegarde ni journal binaire');
    await section.getByRole('link', { name: 'Données personnelles' }).click();
    await expect(page).toHaveURL(PRIVACY);
    expect(api.callsTo('POST', /delete/)).toHaveLength(0);
  });

  test('CA105 : le texte de l\'écran dit la même chose que la page sur les compteurs', async ({ page, api }) => {
    const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
    const sameFacts = [/24 heures/, /une fois la purge planifiée/, /sauvegarde/i, /journal binaire/];

    await signInAs(page, api, ALICE, '/compte');
    const screenSection = page.locator('main section', { has: page.getByRole('heading', { level: 2, name: 'Supprimer mon compte' }) });
    await expect(screenSection).toHaveCount(1);
    const screenText = normalize(await screenSection.innerText());

    await page.goto(PRIVACY);
    await expect(page.getByRole('heading', { level: 1, name: 'Données personnelles' })).toBeVisible();
    const pageText = normalize(await page.locator('main').innerText());

    for (const fact of sameFacts) {
      expect(screenText, `écran Compte : ${fact}`).toMatch(fact);
      expect(pageText, `page Données personnelles : ${fact}`).toMatch(fact);
    }
  });
});

test.describe('Rien de plus collecté (CA118, essai 8)', () => {
  test('CA118 : aucun cookie, aucune requête hors du site, aucun appel d\'API inattendu, sur chaque écran et pendant l\'export', async ({ page, api, context }) => {
    api.addTask(ALICE, { title: 'Une' });
    const origins = new Set<string>();
    const setCookies: string[] = [];
    page.on('request', (request) => origins.add(new URL(request.url()).origin));
    page.on('response', async (response) => {
      if ((await response.headerValue('set-cookie')) !== null) {
        setCookies.push(response.url());
      }
    });
    for (const path of ['/', '/connexion', '/inscription', PRIVACY]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
    await showNotFoundScreen(page);
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.locator('li.task')).toHaveCount(1);
    await page.goto('/compte');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Télécharger mes données' }).click()]);
    await download.path();
    await expect(page.getByText('a commencé')).toBeVisible();

    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => document.cookie)).toBe('');
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    expect(setCookies).toEqual([]);
    expect([...origins].filter((origin) => origin.startsWith('blob:') === false).sort()).toEqual([FRONTEND_ORIGIN, API_ORIGIN]); // la page et l'API, rien d'autre (CA220)
  });
});

test.describe('Étiquettes dans le registre, la page et l\'écran Compte (CA181 à CA183)', () => {
  const registry = readFileSync(REGISTRY, 'utf8');

  test('CA183 : le registre cite les étiquettes dans la ligne « Tâches », la ligne « Export » et une puce de chaque liste', () => {
    const rows = registry.replace(/\r\n/g, '\n').split('\n').filter((line) => line.startsWith('|'));
    const tasks = rows.find((line) => line.startsWith('| Tâches |'));
    const exported = rows.find((line) => line.startsWith('| Export des données |'));
    expect(tasks, 'ligne « Tâches »').toBeDefined();
    expect(exported, 'ligne « Export des données »').toBeDefined();
    expect(tasks).toMatch(/étiquettes attachées \(nom saisi librement\)/);
    expect(exported).toMatch(/tâches et étiquettes de l'utilisateur/);
    expect(bulletsOf(registry, 'Données traitées').filter((bullet) => /étiquette/i.test(bullet))).toHaveLength(1);
    expect(bulletsOf(registry, 'Durées de conservation').filter((bullet) => /étiquette/i.test(bullet))).toHaveLength(2); // suppression du compte + durée propre
    expect(bulletsOf(registry, 'Durées de conservation').find((bullet) => bullet.startsWith('Étiquettes :'))).toMatch(
      /jusqu'à leur suppression par l'utilisateur ou la suppression du compte, sans copie \(ni journal binaire, ni sauvegarde\)/,
    );
  });

  test('CA183 : aucune puce sur les étiquettes ne contient un nouveau « À compléter »', () => {
    for (const heading of ['Données traitées', 'Durées de conservation']) {
      for (const bullet of bulletsOf(registry, heading).filter((item) => /étiquette/i.test(item))) {
        expect(bullet, `${heading} : ${bullet}`).not.toMatch(/à compléter/i);
      }
    }
  });

  test('CA182 : la page montre les étiquettes parmi les données traitées et leur durée, sans « À compléter » sur ces puces', async ({ page }) => {
    await page.goto(PRIVACY);
    const processed = await renderedBullets(page, 'Données traitées');
    const retention = await renderedBullets(page, 'Durées de conservation');
    expect(processed).toContain('Nom de chaque étiquette, saisi librement, et ses liens avec les tâches.');
    expect(retention).toContain(
      "Étiquettes : conservées jusqu'à leur suppression par l'utilisateur ou la suppression du compte, sans copie (ni journal binaire, ni sauvegarde).",
    );
    expect(retention).toContain('Suppression du compte : le compte, ses tâches, ses étiquettes et ses jetons sont effacés.');
    for (const bullet of [...processed, ...retention].filter((item) => /étiquette/i.test(item))) {
      expect(bullet).not.toMatch(/à compléter/i);
    }
    // Question 10 : le texte d'aide sur les données sensibles et les tiers.
    await expect(page.locator('main')).toContainText('Le nom d\'une étiquette est un texte libre.');
    await expect(page.locator('main')).toContainText('données sensibles');
  });

  test('CA182 : la page ne compte pas plus de « À compléter » que le registre n\'en contient', async ({ page }) => {
    await page.goto(PRIVACY);
    const onPage = await page.locator('main .to-complete').count();
    const inRegistry = (registry.match(/À compléter par la cliente/g) ?? []).length;
    expect(onPage).toBeGreaterThan(0);
    expect(onPage).toBeLessThanOrEqual(inRegistry);
  });

  test('CA181 : l\'écran Compte cite les étiquettes dans l\'export et dans ce qui est effacé', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/compte');
    const exportSection = page.locator('main section[aria-labelledby="export-title"]');
    await expect(exportSection).toContainText('toutes vos étiquettes');
    const deleteSection = page.locator('main section', { has: page.getByRole('heading', { level: 2, name: 'Supprimer mon compte' }) });
    await expect(deleteSection).toContainText('toutes vos étiquettes');
    // CA105 reste vrai : les mentions précédentes sont toujours là.
    await expect(deleteSection).toContainText('24 heures');
    await expect(deleteSection).toContainText('Aucune sauvegarde ni journal binaire');
  });

  test('CA182 : la page des données personnelles décrit l\'export et la suppression avec les étiquettes', async ({ page }) => {
    await page.goto(PRIVACY);
    const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    expect(text).toMatch(/tâches et toutes vos étiquettes\. Il ne contient ni mot de passe, ni jeton/);
    expect(text).toMatch(/le compte, ses tâches, ses étiquettes et ses jetons sont effacés/);
  });
});
