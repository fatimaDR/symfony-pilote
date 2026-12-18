# Changelog

## Non publié

### Ajouté

- Interface web en React et TypeScript, compilée par Vite (ADR 004) : inscription, connexion, liste des tâches avec filtre et pages, création, modification, suppression avec confirmation, déconnexion, suppression du compte. Écrans : `/`, `/inscription`, `/connexion`, `/taches`, `/taches/nouvelle`, `/taches/{id}`, `/compte`. La connexion reste active au rechargement dans le même onglet, une heure au plus.
- Page de l'interface servie par Symfony (`WebAppController`) aux adresses listées ci-dessus, sur le même serveur que l'API ; une autre adresse répond 404.
- Tests web Playwright (`npm run test:web`), dans Chrome installé, avec un parcours sur la vraie API et la base `pilote_test`.
- Audit des paquets npm (`npm audit`) dans le workflow `securite.yml`.
- Inscription : `POST /api/register` (CA1 à CA3).
- Connexion par jeton opaque : `POST /api/login` renvoie un jeton Bearer valable une heure, dont seule l'empreinte SHA-256 est stockée (CA4, CA5).
- Limitation des connexions : 5 échecs par minute pour un couple e-mail et IP, 25 par minute pour une IP, puis 429 avec `Retry-After`.
- Déconnexion : `POST /api/logout` ferme le seul jeton présenté et répond 204 ; un jeton absent, inconnu, expiré ou déjà fermé donne 401 (CA23 à CA29).
- Limitation des inscriptions : 5 tentatives par heure et par adresse IP sur `POST /api/register`, toutes comptées (réussies ou refusées), puis 429 avec `Retry-After` et aucun compte créé (CA30 à CA36).
- Gestion des tâches, réservée aux utilisateurs connectés :
  - `GET /api/tasks`, avec filtre `status` et pagination (20 par page, `total`) ;
  - `POST /api/tasks` ;
  - `GET /api/tasks/{id}` ;
  - `PATCH /api/tasks/{id}` (modification partielle) ;
  - `DELETE /api/tasks/{id}`.
- Suppression de compte : `POST /api/account/delete` avec le mot de passe en confirmation ; 204 sans corps, le compte, ses tâches et tous ses jetons sont effacés ; mauvais mot de passe en 403 sans rien supprimer ; 5 tentatives par minute et par compte, puis 429 avec `Retry-After` ; l'e-mail peut être réutilisé aussitôt (CA37 à CA49).
- Erreurs de `/api` au format `application/problem+json`, avec la liste des champs fautifs (`violations`) en 422 et sans trace.
- Migration initiale : tables `app_user`, `access_token` et `task`.
- Tests fonctionnels (PHPUnit) sur MySQL, dont un parcours complet à deux utilisateurs.
- Script `bin/preparer-env.php` qui crée les fichiers de configuration locaux avec des mots de passe aléatoires.
- `compose.yaml` : service MySQL 8.4 sur `127.0.0.1:3307`, avec une base `pilote` et une base `pilote_test`.
- Paquet `symfony/rate-limiter` (pour la limitation des connexions et des inscriptions).
- Contrôles de sécurité sur GitHub, à chaque pull request et chaque lundi : failles connues des paquets et recherche de secrets.
- Page « Données personnelles » `/donnees-personnelles` (texte fixe, sans connexion), liée depuis le pied de page et depuis le formulaire d'inscription. Le registre `docs/registre-traitements.md` et la page sont comparés par un test Playwright (ADR 005).
- Export des données : `GET /api/account/export` renvoie `mes-donnees.json` avec l'e-mail du compte et toutes ses tâches. 5 demandes par heure et par compte, puis 429 avec `Retry-After` (ADR 005). Bouton « Télécharger mes données » sur `/compte`.
- Commande `php bin/console app:purge-expired` : supprime les jetons expirés et retire les compteurs de limitation expirés. La planification horaire chez l'hébergeur n'est pas faite (lot 2).
- Étiquettes par compte : `GET /api/labels`, `POST /api/labels`, `GET`, `PATCH` et `DELETE /api/labels/{id}`. Nom de 1 à 30 caractères, doublon sans casse ni accents refusé (409), 50 étiquettes au plus par compte.
- Étiquettes des tâches : `labelIds` dans `POST /api/tasks` et `PATCH /api/tasks/{id}` (10 au plus, remplacement complet, absent = inchangé) ; `label` répété dans `GET /api/tasks` pour un filtre ET (5 au plus).
- Écran `/etiquettes`, sélecteur d'étiquettes dans le formulaire de tâche, filtre par étiquettes sur `/taches`.
- Migration `Version20261218021934` : tables `label` et `task_label`. Aucune table existante n'est modifiée.

### Modifié

- Le job CI `tests` installe Node 26.13.0, lance `npm ci --ignore-scripts`, `npm run build`, puis `npm run test:web` après PHPUnit. Le nom du job ne change pas.
- Journal binaire MySQL désactivé (`--disable-log-bin` dans `compose.yaml`). Sur un volume existant, les anciens fichiers `binlog.*` se vident avant le redémarrage (procédure dans le README).
- Compteurs d'inscription : clé d'après une empreinte HMAC de l'adresse IP, avec `APP_SECRET` d'au moins 32 octets. Changer `APP_SECRET` remet ces compteurs à zéro.
- Chaque réponse de tâche (création, lecture, modification, liste, export) contient un champ `labels` : liste de `{id, name}`, triée par nom. Ajout d'un champ, aucun champ existant n'est retiré.
- Export des données : ajout de la liste `labels`.
- Suppression de compte : efface aussi ses étiquettes et leurs liens avec les tâches.

### Sécurité

- La page de l'interface envoie une politique CSP restrictive, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` et `Cache-Control: no-store`.
- Un jeton n'est jamais stocké en clair : seule son empreinte SHA-256 est en base.
- Les échecs d'authentification donnent la même réponse 401, quelle qu'en soit la cause (compte inconnu, mauvais mot de passe, jeton absent, inconnu ou expiré).
- Les réponses de connexion et de jeton portent `Cache-Control: no-store`.
- Le propriétaire d'une tâche n'est jamais lu dans la requête ; une tâche d'un autre utilisateur donne la même 404 qu'une tâche inexistante.
- Les jetons expirés sont supprimés à chaque connexion.
- Les mots de passe sont hachés ; le mot de passe n'est jamais renvoyé.
- Les compteurs d'inscription ne contiennent plus l'adresse IP lisible, seulement son empreinte HMAC (ADR 005).
- Les compteurs de connexion sont hachés avec `APP_SECRET` au lieu de `container.build_hash`, valeur non secrète présente dans le cache. `APP_SECRET` doit faire au moins 32 octets.
- La ligne de journal de `ApiExceptionListener` pour une erreur 500 ne contient ni le message ni l'exception. Elle est la seule écrite pour `/api`. Limite connue : hors API, le gestionnaire d'exceptions de Symfony écrit encore le message de l'erreur, par exemple l'adresse demandée (voir README, section « Données personnelles »).
- Journal binaire MySQL désactivé : les suppressions de comptes ne sont plus écrites dans un journal binaire (ADR 005). Sur un volume existant, les anciens fichiers doivent être vidés (voir README).
- Étiquettes filtrées par propriétaire : une étiquette d'un autre compte reçoit la même réponse qu'une étiquette inexistante (404 sur `/api/labels/{id}`, 422 sur `labelIds` et sur `label`).
