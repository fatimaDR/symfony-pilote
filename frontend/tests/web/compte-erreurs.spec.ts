// CA73 à CA76 (suppression du compte) et CA77 à CA82 (erreurs de service, contenu affiché).

import { ALICE, expect, fillCredentials, PASSWORD, problem, signInAs, storedSession, test } from './support';

const LIST = /^\/api\/tasks$/;
const DELETE_ACCOUNT = /^\/api\/account\/delete$/;

test.describe('Suppression du compte (CA73 à CA76)', () => {
  test('CA73 : l\'écran explique que la suppression est immédiate et définitive, et demande le mot de passe', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/compte');
    const main = page.locator('main');
    await expect(main).toContainText('immédiate et définitive');
    await expect(main).toContainText('votre compte');
    await expect(main).toContainText('toutes vos tâches');
    await expect(main).toContainText('tous vos appareils');
    await expect(page.getByLabel('Votre mot de passe, pour confirmer')).toHaveAttribute('type', 'password');
    expect(api.callsTo('POST', DELETE_ACCOUNT)).toHaveLength(0);
  });

  test('CA74 : le bon mot de passe déconnecte, informe et ramène à l\'accueil public', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Disparaît' });
    const token = await signInAs(page, api, ALICE, '/compte');
    await page.getByLabel('Votre mot de passe, pour confirmer').fill(PASSWORD);
    await page.getByRole('button', { name: 'Supprimer définitivement mon compte' }).click();

    await expect(page).toHaveURL('/');
    await expect(page.getByRole('status')).toHaveText('Votre compte a été supprimé, avec toutes vos tâches.');
    await expect(page.getByRole('link', { name: 'Se connecter' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Se déconnecter' })).toHaveCount(0);
    expect(await storedSession(page)).toBeNull();
    const [call] = api.callsTo('POST', DELETE_ACCOUNT);
    expect(call?.body).toEqual({ password: PASSWORD });
    expect(call?.token).toBe(token);
    expect(api.users.has(ALICE)).toBe(false);
    expect(api.tasks).toHaveLength(0);

    await page.goto('/taches');
    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('status')).toHaveCount(0);
  });

  test('CA74 : le message « compte supprimé » ne s\'affiche qu\'une fois', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/compte');
    await page.getByLabel('Votre mot de passe, pour confirmer').fill(PASSWORD);
    await page.getByRole('button', { name: 'Supprimer définitivement mon compte' }).click();
    await expect(page.getByRole('status')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Accueil' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0);
  });

  test('CA75 : mauvais mot de passe (403), message près du champ, rien n\'est supprimé, session gardée', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Reste' });
    await signInAs(page, api, ALICE, '/compte');
    await page.getByLabel('Votre mot de passe, pour confirmer').fill('mauvais-mot-de-passe');
    await page.getByRole('button', { name: 'Supprimer définitivement mon compte' }).click();

    await expect(page.locator('#password-error')).toHaveText('Mot de passe incorrect.');
    await expect(page.getByLabel('Votre mot de passe, pour confirmer')).toHaveAttribute('aria-describedby', 'password-error');
    await expect(page.getByLabel('Votre mot de passe, pour confirmer')).toHaveValue('');
    await expect(page).toHaveURL('/compte');
    await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
    expect(await storedSession(page)).not.toBeNull();
    expect(api.users.has(ALICE)).toBe(true);
    expect(api.tasks).toHaveLength(1);
  });

  test('CA76 : mot de passe vide, erreur près du champ, rien n\'est envoyé', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/compte');
    await page.getByRole('button', { name: 'Supprimer définitivement mon compte' }).click();
    await expect(page.locator('#password-error')).toHaveText('Le mot de passe est obligatoire.');
    expect(api.callsTo('POST', DELETE_ACCOUNT)).toHaveLength(0);
    expect(api.users.has(ALICE)).toBe(true);
  });
});

test.describe('Erreurs de service (CA77 à CA81)', () => {
  test('CA77 : indicateur de chargement visible, aucune donnée périmée affichée comme à jour', async ({ page, api }) => {
    api.addTasks(ALICE, 45, (i) => ({ title: `Tâche ${i + 1}` }));
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.locator('li.task')).toHaveCount(20);

    const hold = api.hold('GET', LIST);
    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page.getByRole('status')).toHaveText('Chargement des tâches…');
    await expect(page.locator('section[aria-busy="true"]')).toBeVisible();
    await expect(page.locator('li.task')).toHaveCount(0); // la page 1 n'est pas laissée à l'écran
    await expect(page.getByText('Page 1 sur 3')).toHaveCount(0);

    hold.release();
    await expect(page.getByText('Page 2 sur 3')).toBeVisible();
    await expect(page.locator('section[aria-busy="false"]')).toBeVisible();
    await expect(page.getByText('Chargement des tâches…')).toHaveCount(0);
  });

  test('CA77 : le chargement d\'une tâche à modifier est signalé', async ({ page, api }) => {
    const task = api.addTask(ALICE, { title: 'Lente' });
    const hold = api.hold('GET', /^\/api\/tasks\/\d+$/);
    await signInAs(page, api, ALICE, `/taches/${task.id}`);
    await expect(page.getByRole('status')).toHaveText('Chargement de la tâche…');
    await expect(page.getByLabel('Titre')).toHaveCount(0);
    hold.release();
    await expect(page.getByLabel('Titre')).toHaveValue('Lente');
  });

  test('CA78 : liste injoignable, message, bouton « Réessayer », session gardée, aucun renvoi automatique', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Revenue' });
    api.respondOnce('GET', LIST, 'abort');
    await signInAs(page, api, ALICE, '/taches');

    await expect(page.getByRole('alert')).toHaveText('Service injoignable, réessayez.');
    expect(await storedSession(page)).not.toBeNull();
    await page.waitForTimeout(800);
    expect(api.callsTo('GET', LIST)).toHaveLength(1);

    await page.getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.getByText('Revenue')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('CA78 : création injoignable, saisie conservée, on peut réessayer, une seule tâche à la fin', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    api.respondOnce('POST', LIST, 'abort');
    await page.getByLabel('Titre').fill('Ma saisie');
    await page.getByLabel('Description (facultative)').fill('Détails');
    await page.getByRole('button', { name: 'Créer la tâche' }).click();

    await expect(page.getByRole('alert')).toHaveText('Service injoignable, réessayez.');
    await expect(page.getByLabel('Titre')).toHaveValue('Ma saisie');
    await expect(page.getByLabel('Description (facultative)')).toHaveValue('Détails');
    expect(await storedSession(page)).not.toBeNull();
    await expect(page.getByRole('button', { name: 'Créer la tâche' })).toBeEnabled();
    expect(api.callsTo('POST', LIST)).toHaveLength(1);

    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page).toHaveURL('/taches');
    expect(api.tasks).toHaveLength(1);
  });

  test('CA78 : connexion injoignable, e-mail conservé, message, session absente', async ({ page, api }) => {
    api.addUser(ALICE);
    api.respondOnce('POST', /login/, 'abort');
    await page.goto('/connexion');
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Service injoignable, réessayez.');
    await expect(page.getByLabel('Adresse e-mail')).toHaveValue(ALICE);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL('/taches');
  });

  test('CA78 : suppression de tâche injoignable, la confirmation reste ouverte avec l\'erreur et permet de réessayer', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'À supprimer' });
    await signInAs(page, api, ALICE, '/taches');
    api.respondOnce('DELETE', /tasks/, 'abort');
    await page.getByRole('button', { name: 'Supprimer la tâche À supprimer' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();

    await expect(dialog.getByRole('alert')).toHaveText('Service injoignable, réessayez.');
    expect(await storedSession(page)).not.toBeNull();
    expect(api.tasks).toHaveLength(1);
    await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(api.tasks).toHaveLength(0);
  });

  test('CA79 : 429 à l\'inscription, à la connexion et à la suppression du compte, délai d\'après Retry-After, sans détail', async ({ page, api }) => {
    api.respondOnce('POST', /register/, problem(429, 'Trop de requêtes, réessayez plus tard.', undefined, { 'Retry-After': '1800' }));
    await page.goto('/inscription');
    await fillCredentials(page, 'secret-email@example.com', PASSWORD);
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.getByRole('alert')).toHaveText('Trop de tentatives. Réessayez dans 30 minutes.');
    await expect(page.getByRole('alert')).not.toContainText('secret-email');
    await expect(page.getByLabel('Adresse e-mail')).toHaveValue('secret-email@example.com');

    api.addUser(ALICE);
    api.respondOnce('POST', /login/, problem(429, 'Trop de requêtes, réessayez plus tard.', undefined, { 'Retry-After': '45' }));
    await page.goto('/connexion');
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Trop de tentatives. Réessayez dans 45 secondes.');
    await expect(page.getByRole('alert')).not.toContainText(PASSWORD);

    api.respondOnce('POST', DELETE_ACCOUNT, problem(429, 'Trop de requêtes, réessayez plus tard.', undefined, { 'Retry-After': '61' }));
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL('/taches');
    await page.goto('/compte');
    await page.getByLabel('Votre mot de passe, pour confirmer').fill(PASSWORD);
    await page.getByRole('button', { name: 'Supprimer définitivement mon compte' }).click();
    await expect(page.getByRole('alert')).toHaveText('Trop de tentatives. Réessayez dans 2 minutes.');
    await expect(page).toHaveURL('/compte');
    await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
    expect(api.users.has(ALICE)).toBe(true);
  });

  test('CA79 : 429 sans Retry-After lisible, message sans délai chiffré', async ({ page, api }) => {
    api.respondOnce('POST', /login/, problem(429, 'Trop de requêtes.', undefined, { 'Retry-After': 'Wed, 21 Oct 2027 07:28:00 GMT' }));
    await page.goto('/connexion');
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Trop de tentatives. Réessayez dans quelques instants.');
  });

  test('CA80 : 500 et réponse imprévue, message générique sans trace, saisie conservée', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    const trace = 'SQLSTATE[HY000] Doctrine\\DBAL\\Exception at /var/www/src/Service/TaskManager.php:42 Stack trace #0';
    api.respondOnce('POST', LIST, { status: 500, contentType: 'application/problem+json', body: { title: 'Erreur interne', detail: trace } });
    await page.getByLabel('Titre').fill('Saisie à garder');
    await page.getByRole('button', { name: 'Créer la tâche' }).click();

    await expect(page.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
    await expect(page.getByLabel('Titre')).toHaveValue('Saisie à garder');
    for (const secret of ['SQLSTATE', 'Doctrine', 'TaskManager', 'Stack trace', '500']) {
      await expect(page.locator('body')).not.toContainText(secret);
    }

    // Réponse imprévue : HTML et statut inattendu
    api.respondOnce('POST', LIST, { status: 502, contentType: 'text/html', body: '<html><body>Bad Gateway nginx/1.2.3</body></html>' });
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
    await expect(page.locator('body')).not.toContainText('nginx');

    // 200 au contenu illisible
    api.respondOnce('POST', LIST, { status: 201, contentType: 'application/json', body: '{pas du json' });
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
    await expect(page.getByLabel('Titre')).toHaveValue('Saisie à garder');
  });

  test('CA80 : 500 sur la liste, message générique et bouton « Réessayer »', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Là' });
    api.respondOnce('GET', LIST, { status: 500, contentType: 'application/problem+json', body: { detail: 'Stack trace #0 App\\Kernel' } });
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
    await expect(page.locator('body')).not.toContainText('Kernel');
    await page.getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.getByText('Là', { exact: true })).toBeVisible();
  });

  test('CA80 : 422 sans violations lisibles, message générique', async ({ page, api }) => {
    api.respondOnce('POST', /login/, { status: 422, contentType: 'application/problem+json', body: { detail: 'x' } });
    await page.goto('/connexion');
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Une erreur est survenue. Réessayez dans un moment.');
  });

  test('CA80 : 500 à la suppression du compte, invitation à vérifier en se reconnectant, session gardée', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/compte');
    api.respondOnce('POST', DELETE_ACCOUNT, { status: 500, contentType: 'application/problem+json', body: { detail: 'trace interne' } });
    await page.getByLabel('Votre mot de passe, pour confirmer').fill(PASSWORD);
    await page.getByRole('button', { name: 'Supprimer définitivement mon compte' }).click();

    const alert = page.getByRole('alert');
    await expect(alert).toContainText('reconnectez-vous');
    await expect(alert).toContainText('Votre compte a peut-être été supprimé');
    await expect(alert).not.toContainText('trace interne');
    await expect(page.getByLabel('Votre mot de passe, pour confirmer')).toHaveValue(PASSWORD);
    expect(await storedSession(page)).not.toBeNull();
  });

  test('CA80 : coupure pendant la suppression du compte, même invitation à vérifier', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/compte');
    api.respondOnce('POST', DELETE_ACCOUNT, 'abort');
    await page.getByLabel('Votre mot de passe, pour confirmer').fill(PASSWORD);
    await page.getByRole('button', { name: 'Supprimer définitivement mon compte' }).click();
    await expect(page.getByRole('alert')).toContainText('Service injoignable');
    await expect(page.getByRole('alert')).toContainText('reconnectez-vous');
  });

  test('CA81 : ni jeton, ni mot de passe, ni donnée technique dans la page, l\'adresse, le stockage local ou la console', async ({ page, api, diagnostics }) => {
    api.addUser(ALICE);
    await page.goto('/connexion');
    await fillCredentials(page, ALICE, 'mauvais-mot-de-passe-secret');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL('/taches');
    // L'adresse change avant que la liste soit demandée : on attend la requête au lieu de la supposer faite.
    await expect.poll(() => api.callsTo('GET', LIST).length, { message: 'la liste doit avoir été demandée' }).toBeGreaterThan(0);
    const token = api.callsTo('GET', LIST)[0]?.token ?? '';
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    api.respondOnce('GET', LIST, { status: 500, contentType: 'application/problem+json', body: { detail: `jeton ${token} mot de passe ${PASSWORD}` } });
    await page.reload();
    await expect(page.getByRole('alert')).toBeVisible();

    const html = await page.content();
    const visible = await page.locator('body').innerText();
    for (const secret of [token, PASSWORD, 'mauvais-mot-de-passe-secret']) {
      expect(html).not.toContain(secret);
      expect(visible).not.toContain(secret);
      expect(page.url()).not.toContain(secret);
      expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(secret);
      expect(diagnostics.everything.join('\n')).not.toContain(secret);
    }
    // le jeton n'est que dans sessionStorage
    expect(await storedSession(page)).toContain(token);
  });
});

test.describe('Contenu affiché (CA82)', () => {
  const HTML_TITLE = '<b>x</b> <img src=x onerror="window.__xss=1"> <script>window.__xss=1</script>';
  const HTML_DESCRIPTION = '<i>desc</i><script>window.__xss=2</script>';

  test('CA82 : titre et description avec HTML apparaissent tels quels dans la liste, le formulaire et les confirmations', async ({ page, api }) => {
    const task = api.addTask(ALICE, { title: HTML_TITLE, description: HTML_DESCRIPTION });
    await signInAs(page, api, ALICE, '/taches');

    // Liste : texte littéral, aucun élément créé par le titre
    await expect(page.locator('li.task .task-title')).toHaveText(HTML_TITLE);
    await expect(page.locator('li.task .task-title *')).toHaveCount(0);
    await expect(page.locator('main img, main script, main b, main i')).toHaveCount(0);

    // Confirmation de suppression
    await page.getByRole('button', { name: `Supprimer la tâche ${HTML_TITLE}`, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('strong')).toHaveText(`« ${HTML_TITLE} »`);
    await expect(dialog.locator('strong *')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Annuler' }).click();

    // Formulaire de modification
    await page.getByRole('link', { name: `Modifier la tâche ${HTML_TITLE}`, exact: true }).click();
    await expect(page.getByLabel('Titre')).toHaveValue(HTML_TITLE);
    await expect(page.getByLabel('Description (facultative)')).toHaveValue(HTML_DESCRIPTION);
    await expect(page.locator('main img, main script, main b, main i')).toHaveCount(0);
    expect(await page.evaluate(() => Reflect.get(window, '__xss'))).toBeUndefined();
    expect(task.title).toBe(HTML_TITLE);
  });

  test('CA82 : une tâche créée avec du HTML reste du texte après enregistrement', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    await page.getByLabel('Titre').fill(HTML_TITLE);
    await page.getByLabel('Description (facultative)').fill(HTML_DESCRIPTION);
    await page.getByRole('button', { name: 'Créer la tâche' }).click();
    await expect(page.locator('li.task .task-title')).toHaveText(HTML_TITLE);
    await expect(page.locator('li.task .task-title')).toHaveText([HTML_TITLE]);
    await expect(page.locator('main img, main script, main b')).toHaveCount(0);
    expect(await page.evaluate(() => Reflect.get(window, '__xss'))).toBeUndefined();
  });

  test('CA82 : une erreur de l\'API contenant du HTML s\'affiche aussi comme du texte', async ({ page, api }) => {
    await page.goto('/inscription');
    api.respondOnce('POST', /register/, problem(422, 'x', [{ propertyPath: 'email', title: '<img src=x onerror="window.__xss=3">Nope' }]));
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.locator('#email-error')).toHaveText('<img src=x onerror="window.__xss=3">Nope');
    await expect(page.locator('#email-error img')).toHaveCount(0);
    expect(await page.evaluate(() => Reflect.get(window, '__xss'))).toBeUndefined();
  });
});
