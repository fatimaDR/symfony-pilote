// CA50 à CA58 : inscription, connexion, session, déconnexion.

import { expect, fillCredentials, loginThroughForm, PASSWORD, ALICE, BOB, signInAs, storedSession, test, problem } from './support';

test.describe('Inscription et connexion (CA50 à CA53)', () => {
  test('CA50 : une inscription valide annonce le compte créé et ramène à la connexion avec l\'e-mail prérempli', async ({ page, api }) => {
    await page.goto('/inscription');
    await fillCredentials(page, 'nouvelle@example.com', PASSWORD);
    await page.getByRole('button', { name: 'Créer mon compte' }).click();

    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('status')).toHaveText('Votre compte est créé. Vous pouvez maintenant vous connecter.');
    await expect(page.getByLabel('Adresse e-mail')).toHaveValue('nouvelle@example.com');
    await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveValue('');
    const [call] = api.callsTo('POST', /^\/api\/register$/);
    expect(call?.body).toEqual({ email: 'nouvelle@example.com', password: PASSWORD });
    expect(call?.token).toBeNull();
    expect(await storedSession(page)).toBeNull();
  });

  test('CA51 : une connexion valide arrive sur la liste des tâches, jeton dans sessionStorage seulement', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Ma première tâche' });
    await loginThroughForm(page, api, ALICE);

    await expect(page).toHaveURL('/taches');
    await expect(page.getByText('Ma première tâche')).toBeVisible();
    const login = api.callsTo('POST', /^\/api\/login$/)[0];
    expect(login?.body).toEqual({ email: ALICE, password: PASSWORD });
    const list = api.callsTo('GET', /^\/api\/tasks$/)[0];
    expect(list?.token).toMatch(/^[0-9a-f]{64}$/);
    expect(await storedSession(page)).toContain(list?.token ?? 'absent');
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    expect(page.url()).not.toContain(list?.token ?? 'absent');
  });

  test('CA52 : identifiants refusés, message unique identique pour e-mail inconnu et mauvais mot de passe, mot de passe vidé', async ({ page, api }) => {
    api.addUser(ALICE);
    await page.goto('/connexion');

    await fillCredentials(page, ALICE, 'mauvais-mot-de-passe');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveCount(1);
    await expect(alert).toHaveText('Identifiants incorrects.');
    await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Adresse e-mail')).toHaveValue(ALICE);

    await fillCredentials(page, 'inconnu@example.com', PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveText('Identifiants incorrects.');
    await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveValue('');
    await expect(page.locator('main')).not.toContainText(/existe|inconnu|introuvable/i);
    expect(await storedSession(page)).toBeNull();
  });

  test('CA52 : un e-mail mal formé donne aussi « identifiants incorrects »', async ({ page, api }) => {
    api.addUser(ALICE);
    await page.goto('/connexion');
    await fillCredentials(page, 'pas-un-email', PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Identifiants incorrects.');
  });

  test('CA53 : champs vides à la connexion, une erreur près de chaque champ, rien n\'est envoyé', async ({ page, api }) => {
    await page.goto('/connexion');
    await page.getByRole('button', { name: 'Se connecter' }).click();

    await expect(page.locator('#email-error')).toHaveText("L'e-mail est obligatoire.");
    await expect(page.locator('#password-error')).toHaveText('Le mot de passe est obligatoire.');
    await expect(page.getByLabel('Adresse e-mail')).toHaveAttribute('aria-describedby', 'email-error');
    await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveAttribute('aria-describedby', 'password-error');
    expect(api.calls).toHaveLength(0);
  });

  test('CA53 : à l\'inscription, e-mail vide et mot de passe trop court, erreurs près des champs', async ({ page, api }) => {
    await page.goto('/inscription');
    await fillCredentials(page, '', 'court');
    await page.getByRole('button', { name: 'Créer mon compte' }).click();

    await expect(page.locator('#email-error')).toHaveText("L'e-mail est obligatoire.");
    await expect(page.locator('#password-error')).toHaveText('Le mot de passe doit contenir au moins 12 caractères.');
    expect(api.calls).toHaveLength(0);
  });

  test('CA53 : e-mail mal formé refusé par l\'API (422), erreur près du champ, e-mail conservé, mot de passe vidé', async ({ page, api }) => {
    await page.goto('/inscription');
    await fillCredentials(page, 'pas-un-email', PASSWORD);
    await page.getByRole('button', { name: 'Créer mon compte' }).click();

    await expect(page.locator('#email-error')).toHaveText("L'e-mail n'est pas valide.");
    await expect(page.getByLabel('Adresse e-mail')).toHaveValue('pas-un-email');
    await expect(page.getByLabel('Adresse e-mail')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveValue('');
    expect(api.callsTo('POST', /register/)).toHaveLength(1);
  });

  test('CA53 : e-mail déjà inscrit, erreur de l\'API près du champ e-mail', async ({ page, api }) => {
    api.addUser(ALICE);
    await page.goto('/inscription');
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Créer mon compte' }).click();

    await expect(page.locator('#email-error')).toHaveText('Cet e-mail est déjà utilisé.');
    await expect(page.getByLabel('Adresse e-mail')).toHaveValue(ALICE);
    await expect(page).toHaveURL('/inscription');
  });
});

test.describe('Pages réservées et session (CA54 à CA58)', () => {
  for (const path of ['/taches', '/compte', '/taches/nouvelle', '/taches/5', '/taches?status=en_cours&page=2']) {
    test(`CA54 : ${path} sans session mène à la connexion, sans tâche ni appel à l'API`, async ({ page, api }) => {
      api.addTask(ALICE, { title: 'Secrète' });
      await page.goto(path);

      await expect(page).toHaveURL('/connexion');
      await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
      await expect(page.locator('li.task')).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText('Secrète');
      expect(api.calls).toHaveLength(0);
    });
  }

  test('CA55 : 401 sur la liste, connexion avec « session expirée », aucune donnée, retour à la liste filtrée et paginée', async ({ page, api }) => {
    api.addTasks(ALICE, 45, (i) => ({ title: `Tâche ${i + 1}`, status: 'en_cours' }));
    const token = await signInAs(page, api, ALICE, '/taches?status=en_cours&page=2');
    await expect(page.locator('li.task')).toHaveCount(20);

    api.revokeAllTokens(); // l'API répond désormais 401 à ce jeton
    await page.getByRole('button', { name: 'Suivant' }).click();

    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('status')).toHaveText('Votre session a expiré. Reconnectez-vous pour continuer.');
    await expect(page.locator('li.task')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Tâche 3');
    expect(await storedSession(page)).toBeNull();
    expect(await page.content()).not.toContain(token);

    api.addUser(ALICE);
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL('/taches?status=en_cours&page=3');
  });

  test('CA55 : une action (création) refusée en 401 mène aussi à la connexion, sans la saisie à l\'écran', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches/nouvelle');
    api.revokeAllTokens();
    await page.getByLabel('Titre').fill('Titre secret en cours de saisie');
    await page.getByRole('button', { name: 'Créer la tâche' }).click();

    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('status')).toContainText('Votre session a expiré');
    await expect(page.locator('body')).not.toContainText('Titre secret');
  });

  test('CA55 : une session dont l\'heure est dépassée au chargement est effacée et signalée', async ({ page }) => {
    await page.goto('/connexion');
    await page.evaluate(() =>
      sessionStorage.setItem('pilote.session', JSON.stringify({ token: 'a'.repeat(64), expiresAt: Date.now() - 1000 })),
    );
    await page.goto('/taches');

    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('status')).toContainText('Votre session a expiré');
    expect(await storedSession(page)).toBeNull();
  });

  test('CA55 : après expiration sur le formulaire d\'une tâche, la reconnexion mène à la liste (seule la liste est gardée)', async ({ page, api }) => {
    const task = api.addTask(ALICE, { title: 'À modifier' });
    await signInAs(page, api, ALICE, `/taches/${task.id}`);
    await expect(page.getByLabel('Titre')).toHaveValue('À modifier');
    api.revokeAllTokens();
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL('/connexion');

    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL('/taches');
  });

  test('CA56 : après déconnexion, « précédent » n\'affiche plus les tâches (retour interne puis retour d\'un autre site)', async ({ page, api, context }) => {
    api.addTasks(ALICE, 3, (i) => ({ title: `Confidentielle ${i + 1}` }));
    await loginThroughForm(page, api, ALICE);
    await page.getByRole('link', { name: 'Mon compte' }).click();
    await page.getByRole('link', { name: 'Liste' }).click();
    await expect(page.getByText('Confidentielle 1')).toBeVisible();

    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
    expect(await storedSession(page)).toBeNull();
    // « session expirée » ne doit pas s'afficher après un choix volontaire
    await expect(page.getByRole('status')).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
    await expect(page.locator('li.task')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Confidentielle');

    // Essai 7 : en revenant d'un autre site.
    await context.route('http://autre-site.test/', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Autre site</title><p>ailleurs</p>' }),
    );
    await page.goto('/taches');
    await expect(page).toHaveURL('/connexion');
    await page.goto('http://autre-site.test/');
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Confidentielle');
    await page.goBack();
    await expect(page.locator('li.task')).toHaveCount(0);
  });

  test('CA56 : le bouton « précédent » mène à la connexion même depuis une page réservée gardée dans l\'historique', async ({ page, api }) => {
    api.addTasks(ALICE, 2, (i) => ({ title: `Gardée ${i + 1}` }));
    await signInAs(page, api, ALICE, '/taches');
    await page.getByRole('link', { name: 'Mon compte' }).click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL('/connexion');

    await page.goBack(); // retour sur /taches
    await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Gardée');
    expect(api.callsTo('GET', /^\/api\/tasks$/)).toHaveLength(1); // aucune relecture avec l'ancien jeton
  });

  test('CA57 : déconnexion dont l\'appel échoue (réseau coupé), l\'appareil est quand même déconnecté', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches');
    api.respondOnce('POST', /logout/, 'abort');
    await page.getByRole('button', { name: 'Se déconnecter' }).click();

    await expect(page).toHaveURL('/connexion');
    expect(await storedSession(page)).toBeNull();
    await expect.poll(() => api.callsTo('POST', /logout/).length).toBe(1);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
    await page.goto('/taches');
    await expect(page).toHaveURL('/connexion');
  });

  test('CA57 : déconnexion refusée en 401 par l\'API, l\'appareil est quand même déconnecté', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches');
    await expect(page.getByText("Vous n'avez encore aucune tâche.")).toBeVisible();
    api.revokeAllTokens();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();

    await expect(page).toHaveURL('/connexion');
    await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
    expect(await storedSession(page)).toBeNull();
    await expect.poll(() => api.callsTo('POST', /logout/).length).toBe(1);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('CA57 : la déconnexion envoie le jeton à /api/logout sans l\'attendre', async ({ page, api }) => {
    const token = await signInAs(page, api, ALICE, '/taches');
    const hold = api.hold('POST', /logout/);
    await page.getByRole('button', { name: 'Se déconnecter' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible(); // réponse non encore rendue
    await expect.poll(() => api.callsTo('POST', /logout/).length).toBe(1);
    expect(api.callsTo('POST', /logout/)[0]?.token).toBe(token);
    hold.release();
  });

  test('CA58 : le rechargement dans le même onglet garde la session, un nouvel onglet demande la connexion', async ({ page, api, context }) => {
    api.addTask(ALICE, { title: 'Toujours là' });
    await signInAs(page, api, ALICE, '/taches');
    await page.reload();
    await expect(page.getByText('Toujours là')).toBeVisible();
    await expect(page).toHaveURL('/taches');

    const other = await context.newPage();
    await other.goto('/taches');
    await expect(other).toHaveURL('/connexion');
    await expect(other.locator('li.task')).toHaveCount(0);
    expect(await storedSession(other)).toBeNull();
    await other.close();
    await expect(page.getByText('Toujours là')).toBeVisible();
  });

  test('CA58 : après une heure, le rechargement ne garde plus la session', async ({ page, api }) => {
    await signInAs(page, api, ALICE, '/taches');
    await page.evaluate((key) => {
      const raw = sessionStorage.getItem(key);
      const session: unknown = raw === null ? null : JSON.parse(raw);
      if (typeof session === 'object' && session !== null) {
        sessionStorage.setItem(key, JSON.stringify({ ...session, expiresAt: Date.now() - 1 }));
      }
    }, 'pilote.session');
    await page.reload();
    await expect(page).toHaveURL('/connexion');
  });

  test('Défaut corrigé : l\'adresse demandée n\'est pas rendue après une déconnexion volontaire', async ({ page, api }) => {
    api.addTasks(ALICE, 45, (i) => ({ title: `Tâche ${i + 1}`, status: 'en_cours' }));
    await signInAs(page, api, ALICE, '/taches?status=en_cours&page=2');
    await expect(page.locator('li.task')).toHaveCount(20);
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL('/connexion');

    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL('/taches');
  });

  test('Défaut corrigé : l\'adresse demandée n\'est pas rendue à un autre utilisateur après une déconnexion', async ({ page, api }) => {
    api.addTasks(ALICE, 30, (i) => ({ title: `Tâche d'Alice ${i + 1}` }));
    await signInAs(page, api, ALICE, '/taches?page=2');
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL('/connexion');

    api.addUser(BOB);
    await fillCredentials(page, BOB, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL('/taches');
    await expect(page.locator('body')).not.toContainText("Tâche d'Alice");
    await expect(page.getByText("Vous n'avez encore aucune tâche.")).toBeVisible();
  });

  test('Défaut corrigé : après déconnexion puis « précédent », la personne suivante n\'arrive pas sur l\'adresse de la précédente', async ({ page, api }) => {
    const task = api.addTask(ALICE, { title: "Tâche d'Alice" });
    await signInAs(page, api, ALICE, `/taches/${task.id}`);
    await expect(page.getByLabel('Titre')).toHaveValue("Tâche d'Alice");
    await page.getByRole('link', { name: 'Mon compte' }).click();
    await expect(page).toHaveURL('/compte');
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL('/connexion');

    // « précédent » ramène l'adresse de la tâche : l'application renvoie à la connexion sans la garder.
    await page.goBack();
    await expect(page).toHaveURL('/connexion');

    api.addUser(BOB);
    await fillCredentials(page, BOB, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL('/taches');
    await expect(page.getByText("Vous n'avez encore aucune tâche.")).toBeVisible();
  });

  test('Défaut corrigé : un visiteur dirigé vers la connexion retrouve l\'adresse demandée après sa connexion', async ({ page, api }) => {
    api.addTask(ALICE, { title: 'Cible' });
    api.addUser(ALICE);
    await page.goto('/taches?status=a_faire');
    await expect(page).toHaveURL('/connexion');
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page).toHaveURL('/taches?status=a_faire');
  });

  test('Erreur d\'API inattendue : 401 simulé à la connexion ne laisse aucun jeton', async ({ page, api }) => {
    api.respondOnce('POST', /login/, problem(401, 'Une authentification valide est requise.'));
    await page.goto('/connexion');
    await fillCredentials(page, ALICE, PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Identifiants incorrects.');
    expect(await storedSession(page)).toBeNull();
  });
});
