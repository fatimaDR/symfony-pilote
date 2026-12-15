# ADR 001 - API de gestion des tâches

## 1. Statut

Proposé le 2026-12-15. L'ajout du paquet `symfony/rate-limiter` attend l'accord de la cliente.

## 2. Contexte

Spécification : [001-gestion-taches.md](../specs/001-gestion-taches.md) (CA1 à CA22). Le projet a Symfony 7.4, Doctrine et SecurityBundle (`composer.json`), mais ni entité, ni migration, ni pare-feu utile (`config/packages/security.yaml` : fournisseur en mémoire vide). Dépôt bientôt public, 8 Go de RAM, fichiers `.env` inaccessibles aux agents : la solution n'ajoute ni secret, ni variable, ni conteneur.

## 3. Décision

**Authentification : jeton opaque, haché en base, lu par l'`access_token` natif.**
- `json_login` vérifie e-mail et mot de passe. Un gestionnaire de succès crée un jeton de 32 octets aléatoires (hexadécimal), n'enregistre que son SHA-256 et renvoie le jeton une seule fois, avec `Cache-Control: no-store`. Il supprime aussi les jetons expirés.
- Chaque appel envoie `Authorization: Bearer <jeton>`. Jeton absent, inconnu ou expiré : même réponse 401.
- Deux pare-feu sans session : `login` (`^/api/login$`) et `api` (`^/api`). Séparés, pour que la limitation ne s'applique pas aux appels par jeton. `access_control` : inscription et connexion publiques, le reste de `/api` exige `ROLE_USER`.

**Limitation des connexions : `login_throttling` natif**, 5 échecs par minute pour un couple e-mail + IP et 25 par IP, puis 429. Compteurs dans le cache fichier, sans Redis.

**Paquet à ajouter (un seul)** : `symfony/rate-limiter` `7.4.*`, exigé par `login_throttling`. Il installe aussi `symfony/options-resolver`.

**Données** (InnoDB, utf8mb4, identifiants `INT UNSIGNED` auto-incrémentés)

| Table | Colonnes | Clés et index |
|---|---|---|
| `app_user` | `id`, `email` VARCHAR(180), `password` VARCHAR(255) | unique `email` |
| `access_token` | `id`, `user_id`, `token_hash` CHAR(64), `expires_at` INT UNSIGNED (secondes Unix) | unique `token_hash` ; index `expires_at` ; `user_id` vers `app_user`, ON DELETE CASCADE |
| `task` | `id`, `owner_id`, `title` VARCHAR(120), `description` VARCHAR(2000) NULL, `status` VARCHAR(20), `priority` VARCHAR(20), `due_date` DATE NULL | index (`owner_id`, `status`) ; `owner_id` vers `app_user`, ON DELETE CASCADE |

Statut et priorité sont des enums PHP. L'e-mail est enregistré en minuscules. L'ordre « plus récente d'abord » est `id DESC`. `expires_at` est un entier pour éviter toute erreur de fuseau.

**Routes** (JSON ; champs `id`, `title`, `description`, `status`, `priority`, `dueDate` au format `AAAA-MM-JJ`)

| Route | Succès | Erreurs propres |
|---|---|---|
| `POST /api/register` (`email`, `password`) | 201 `{id, email}` | 400, 415, 422 (dont e-mail déjà utilisé) |
| `POST /api/login` (`email`, `password`) | 200 `{token, tokenType, expiresIn: 3600}` | 400, 401, 429 |
| `GET /api/tasks?status=&page=` | 200 `{items, page, perPage: 20, total}` | 401, 422 |
| `POST /api/tasks` | 201 + `Location` | 400, 401, 415, 422 |
| `GET /api/tasks/{id}` | 200 | 401, 404 |
| `PATCH /api/tasks/{id}` | 200 | 400, 401, 404, 415, 422 |
| `DELETE /api/tasks/{id}` | 204 | 401, 404 |

- **Erreurs** : `application/problem+json` avec `type`, `title`, `status`, `detail` et, en 422, `violations: [{propertyPath, title}]`. Un écouteur unique couvre tout `/api` avec des textes fixes en français : le rendu natif dépend de l'en-tête `Accept` et ajoute la trace en mode debug.
- **404** : la tâche est cherchée par `id` **et** propriétaire en une requête. Tâche d'autrui et tâche inexistante suivent donc le même chemin. Un Voter serait redondant.
- **Pagination** : taille fixe de 20. Page absente = 1 ; page invalide ou statut inconnu = 422 ; page trop grande = `items` vide avec le vrai `total`.
- **Validation** : les champs d'entrée sont `mixed`, sans valeur obligatoire au constructeur, et contrôlés par `Assert\Sequentially` (type, puis contenu). Sinon Symfony s'arrête aux erreurs de type et ne signale pas tous les champs (CA3, CA8). Messages en français dans les contraintes.
- **PATCH** : `TaskInput` est prérempli depuis la tâche, puis les champs présents le remplacent. Mêmes règles qu'à la création ; `null` efface `description` ou `dueDate`. L'entité n'est touchée qu'après validation (CA15).

**Organisation de `src/`** : `Controller/` (minces), `Dto/`, `Entity/`, `Enum/`, `Repository/`, `Service/`, `Security/`, `EventListener/`, `Http/`.

**Schéma de test** : `tests/bootstrap.php` lance, en sous-processus et avec `--env=test` explicite, `doctrine:schema:drop --full-database --force` puis `doctrine:migrations:migrate --no-interaction`, et s'arrête si l'une échoue. Les tests vérifient ainsi la vraie migration. `ApiTestCase` vide `app_user` avant chaque test ; la cascade vide le reste. En développement, seule la migration montante est lancée : elle n'utilise que `CREATE` et `REFERENCES`, déjà accordés par `docker/mysql/init/01-bases.sh`.

## 4. Alternatives écartées

- **`lexik/jwt-authentication-bundle`** : ajoute un bundle et ses dépendances, une paire de clés et une phrase secrète à protéger dans un dépôt public, et un jeton volé ne peut pas être révoqué simplement.
- **`access_token` natif avec OIDC** : demande un fournisseur d'identité ou des clés, et des paquets JWT en plus.
- **Session PHP et cookie** : aucun paquet, mais impose une protection CSRF et convient mal à un client d'API.
- **Limiteur écrit à la main** : évite un paquet, mais c'est du code de sécurité à maintenir.
- **`dama/doctrine-test-bundle`** : tests plus rapides, gain inutile à cette taille.
- **API Platform** : trop lourd pour sept routes.

## 5. Conséquences

- **Avantages** : un paquet direct, aucune clé, jetons révocables par suppression en base, base volée sans jeton utilisable.
- **Coût** : une lecture SQL par appel, négligeable ici.
- **Limites acceptées** : un message d'inscription révèle qu'un e-mail existe (CA2 le demande) ; le temps de réponse à la connexion peut aussi le laisser deviner ; l'inscription n'est pas limitée. À revoir avant une ouverture au public, comme le RGPD. HTTPS obligatoire hors du poste local.
- **Sans date de création** : les tâches existantes n'en auront pas si ce besoin apparaît plus tard.
- **Retour arrière** : `down()` est refusé, car le compte de développement n'a pas `DROP`. Une correction passe par une nouvelle migration.

## 6. Tâches

Ordre obligatoire. Chaque tâche écrit ses tests et se termine avec `php bin/phpunit` et `php bin/console lint:container` au vert.

| N° | Rôle | Fichiers | CA | Critère de fin |
|---|---|---|---|---|
| 1a | backend-developer | `src/Enum/{TaskStatus,TaskPriority}.php`, `tests/bootstrap.php` | - | Enums conformes à la spécification ; le schéma de test est recréé à chaque lancement de PHPUnit |
| 1b | database-engineer | `src/Entity/{User,AccessToken,Task}.php`, `src/Repository/{User,AccessToken,Task}Repository.php`, `migrations/Version*.php` | Base de 9, 11, 13, 19 | SQL de la migration relu ; `doctrine:schema:validate --env=test` réussit |
| 1c | qa-engineer | `tests/Functional/TaskRepositoryTest.php` | Base de 9, 11, 13, 19 | Recherche par propriétaire, filtre et pagination testés sur MySQL |
| 2 | backend-developer | `src/EventListener/ApiExceptionListener.php`, `src/Http/ProblemResponse.php`, `src/Controller/RegisterController.php`, `src/Dto/RegisterInput.php`, `src/Service/UserRegistrar.php`, `tests/Functional/{ApiTestCase,RegisterTest,ApiErrorTest}.php` | 1, 2, 3 | Plusieurs champs faux donnent plusieurs violations ; le doublon est géré par l'index unique ; aucune trace dans les erreurs |
| 3 | backend-developer, **après accord sur le paquet** | `composer.json`, `composer.lock`, `symfony.lock`, `config/packages/security.yaml`, `config/routes.yaml`, `src/Security/{AccessTokenHandler,LoginSuccessHandler,AuthenticationFailureResponder}.php`, `tests/Functional/LoginTest.php` | 4, 5, 6 | 401 identiques pour compte inconnu et mauvais mot de passe ; jeton expiré refusé ; 6e essai après 5 échecs = 429 ; seul le hachage est en base |
| 4 | backend-developer | `src/Controller/TaskReadController.php`, `src/Dto/{TaskView,TaskListQuery}.php`, `tests/Functional/TaskReadTest.php` | 6, 9 à 13, 19 à 22 | Liste, filtre, pages et consultation conformes ; les deux 404 ont le même corps |
| 5 | backend-developer | `src/Controller/TaskWriteController.php`, `src/Dto/TaskInput.php`, `src/Service/{TaskInputReader,TaskManager}.php`, `tests/Functional/TaskWriteTest.php` | 6 à 8, 14 à 18 | Création, modification partielle et suppression conformes ; tâche relue inchangée après chaque refus |
| 6 | qa-engineer | `tests/Functional/TaskJourneyTest.php` | 1 à 22 | Parcours complet à deux utilisateurs ; tableau CA vers test rendu, sans critère oublié |
| 7 | documentation-agent | `README.md` | - | Installation avec migration et exemples d'appels, vérifiés, sans secret |

Points d'attention :
- **Tâche 1** : découpée en trois, car le garde-fou limite les dossiers où chaque rôle peut écrire.
- **Tâche 1b** : `isTransactional()` renvoie `false` (MySQL valide seul les `CREATE TABLE`) ; `User::eraseCredentials()` vide avec `#[\Deprecated]`, sinon PHPUnit échoue (`failOnDeprecation`).
- **Tâche 3** : la route de connexion porte `_format: json`, sinon `json_login` ignore une requête sans `Content-Type` JSON. `LoginTest` vide le cache `cache.rate_limiter` avant chaque test. L'expiration se teste en modifiant `expires_at` en base.
- **Après la tâche 5** : relecture par code-reviewer et security-engineer, sans écriture.
