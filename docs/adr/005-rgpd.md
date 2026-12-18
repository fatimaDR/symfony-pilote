# ADR 005 - Protection des données personnelles (lot 1)

## 1. Statut

Accepté par la cliente le 2026-12-17, y compris le vidage des anciens journaux binaires avec le mot de passe administrateur lu dans le conteneur.

## 2. Contexte

Spécification : [005-rgpd.md](../specs/005-rgpd.md). La cliente a validé le **lot 1** (CA86 à CA90, CA92 à CA106, CA108, CA109, CA112, CA118 à CA120, CA128 à CA130 ; CA110, suppression des journaux après 30 jours, reporté au lot 2 par la cliente le 2026-12-18), les recommandations de la section 5 et la **désactivation du journal binaire**. Valeurs retenues : D3 JSON, D5 24 h, D6 30 jours, D7 un mois, D8 5 par heure et par compte, âge minimum 15 ans. Les ADR 001 à 004 restent en vigueur. **Aucun paquet, aucune migration, aucune variable d'environnement.** Pas de Monolog, pas de `symfony/scheduler`.

## 3. Décision

**Page « Données personnelles » : `/donnees-personnelles`, texte statique dans l'interface.**
- Route ajoutée à la liste fermée de `src/Controller/WebAppController.php` ; `assets/router.ts` (route `privacy`, ni réservée ni « invité seulement »), `assets/App.tsx`, nouvelle page `assets/pages/PersonalData.tsx`. Aucune ressource extérieure : la CSP actuelle suffit (CA94).
- Lien dans un **pied de page commun** (`assets/components/Footer.tsx`, rendu par `App.tsx` sous `<main>`, donc aussi sur la page « introuvable ») et dans un paragraphe placé juste après le formulaire de `assets/pages/Register.tsx` (CA87, CA88).
- Responsable, contact, hébergeur, destinataires et base légale : texte visible « À compléter par la cliente » (CA90).
- Copies annoncées (CA106) : compteurs (fenêtre puis 24 h au plus), jetons (une heure puis 24 h au plus), journaux de l'application (sans donnée personnelle, 30 jours au plus). « Aucune sauvegarde ni journal binaire n'est tenu. »
- **Page et registre identiques (CA93, CA130)** : `docs/registre-traitements.md` contient deux listes à puces, « Données traitées » et « Durées de conservation », que la page reprend mot pour mot dans deux listes (`#donnees`, `#durees`). Un test Playwright lit le fichier Markdown, extrait ces deux listes et les compare aux `<li>` de la page : un écart fait échouer la CI.

**Export : `GET /api/account/export`**, à côté de `/api/account/delete` (ressource « compte » ; pas de pluriel ni d'identifiant, car on n'exporte que le compte du jeton).
- `#[CurrentUser]` seul : rien n'est lu dans la requête (CA100). Pare-feu `api` inchangé : 401 comme CA6 (CA99).
- Ordre : `consume()` du limiteur `account_export` (`fixed_window`, 5, `1 hour`, clé = identifiant du compte), puis lecture. Refus : 429 avec `Retry-After` et `Cache-Control: no-store`, comme `AccountDeletionController`.
- Corps : `{"exportedAt": "<ISO 8601 avec fuseau>", "account": {"email": ...}, "tasks": [TaskView...]}`. **Toutes les tâches, sans pagination** : nouvelle méthode `TaskRepository::findAllByOwner()` (id décroissant). Dérogation à la règle « listes paginées » voulue par CA95 ; la limite de 5 par heure borne le coût.
- `JsonResponse` avec `JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT` : accents et HTML lisibles tels quels (CA96). Les options `JSON_HEX_*` par défaut sont retirées sans risque, car la réponse est une pièce jointe non interprétée.
- En-têtes : `Content-Type: application/json; charset=UTF-8`, `Content-Disposition: attachment; filename="mes-donnees.json"`, `Cache-Control: no-store` (Symfony ajoute `private`), `X-Content-Type-Options: nosniff` (CA101).
- Interface : `exportAccount()` dans `assets/api.ts` passe par `authed()` (en-tête `Authorization`, jamais d'URL avec jeton). Il lit `response.blob()` en entier, puis `URL.createObjectURL()`, clique sur un `<a download>` temporaire et révoque l'URL. Si la lecture échoue, aucun fichier n'est proposé et le message de CA78 ou CA80 s'affiche (CA103).

**Purges sans visiteur (CA109, CA112) : commande `app:purge-expired`** (`src/Command/PurgeExpiredDataCommand.php`). Elle appelle `AccessTokenRepository::deleteExpired(time())`, qui existe déjà, puis `prune()` sur `cache.rate_limiter`, injecté comme `PruneableInterface` (ADR 003, essai 5). Une exécution **toutes les heures** garantit les 24 h.
- Livré maintenant : la commande, son test et la documentation de la planification dans le README (ligne `cron`, ou Planificateur de tâches Windows en local).
- Lot 2 : la planification réelle chez l'hébergeur, et la preuve qu'elle tourne.

**Compteur d'inscription sans IP lisible (CA120).** Un service `src/Http/ClientIpKey.php` renvoie `hash_hmac('sha256', (string) $ip, %kernel.secret%)`. `RegisterController` l'utilise comme clé. Même IP, même clé : la limite ne change pas.
- `RegisterTest` construisait la clé `registration-127.0.0.1` : il la calcule désormais avec ce service, pris dans le conteneur de test.
- Pour CA125, rien ne change : on hache `getClientIp()`, qui donnera l'IP réelle une fois les proxys de confiance définis.
- Si `APP_SECRET` change, les compteurs repartent à zéro. L'empreinte reste une donnée personnelle et la page la déclare (question 13).

**Journaux sans donnée personnelle (CA119).**
- Aujourd'hui : sans Monolog, `logger` est le `Logger` de HttpKernel. Sans sortie configurée, il écrit par `error_log()` à partir du niveau `error`, donc dans le terminal de `php -S`, ou dans le fichier `error_log` de `php.ini` s'il est défini (à vérifier).
- Ce qui est écrit : 401, 403, 422 et 429 sont des réponses, pas des exceptions, et rien n'est écrit à ce niveau. Une 500 écrit une ligne dans `ApiExceptionListener` avec `getMessage()`. **Risque réel** : une erreur MySQL 1062 recopie la valeur en double (« Duplicate entry 'x@example.com' »).
- Correction : la ligne garde la classe, le code, le fichier et la ligne. Elle ne garde ni le message ni l'exception en contexte.
- Preuve en deux tests :
  - un test unitaire du listener, avec un faux logger PSR-3 et une exception dont le message contient un e-mail ;
  - un test fonctionnel : en `when@test`, `config/services.yaml` déclare `logger` sur `%kernel.logs_dir%/test.log` au niveau `debug`. Le test vide ce fichier, envoie une inscription refusée et des réponses 401, 403, 422 et 429 avec des valeurs repères, puis vérifie qu'aucune n'apparaît dans le fichier.

**Journal binaire désactivé (CA108)** : `--disable-log-bin` ajouté à `command` dans `compose.yaml`.
- Les données InnoDB ne sont pas touchées. Sur un volume existant, les fichiers `binlog.*` restent sur le disque et ne sont plus purgés automatiquement. Il faut donc les vider **avant** le redémarrage, application arrêtée : `docker compose exec db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -e "RESET BINARY LOGS AND GTIDS"'` (syntaxe 8.4, `RESET MASTER` n'existe plus). Ensuite : `docker compose up -d --wait`.
- La CI n'est pas concernée : un conteneur de service GitHub ne prend pas d'arguments `mysqld`. La base de CI est jetable et ne contient que des données fictives.

**Écran Compte** (`assets/pages/Account.tsx`) :
- nouvelle section « Télécharger mes données », avec un bouton et une phrase sur le contenu du fichier ;
- dans la section de suppression, une phrase sur les copies (compteurs et jetons, 24 h au plus après leur fin ; ni sauvegarde ni journal binaire) et un lien vers la page (CA105).

## 4. Alternatives écartées

- **Page servie par Twig ou fichier Markdown rendu** : un paquet ou un rendu HTML de plus, pour un texte fixe.
- **Source unique TypeScript importée par le registre** : le registre est un document Markdown pour la cliente ; un test de comparaison suffit.
- **Lien `?token=` ou cookie pour le téléchargement** : le jeton fuirait dans l'historique, les journaux ou un cookie (CA118).
- **Export paginé ou en plusieurs fichiers** : contraire à CA95 et à « un seul fichier » (D3).
- **`symfony/scheduler` ou `symfony/messenger`** : paquets et processus permanent pour deux requêtes par heure.
- **IP tronquée ou SHA-256 sans secret** : la première mélange des visiteurs, la seconde se retrouve par force brute sur IPv4.
- **Monolog avec un processeur de masquage** : un paquet, et un masquage par motif laisse passer ce qu'il ne connaît pas.
- **Journal binaire gardé 7 jours** : inutile sans réplication ni restauration à un instant donné.

## 5. Conséquences

- **Avantages** : aucun paquet, une route, une commande, un service, une option MySQL ; la page et le registre ne peuvent plus diverger sans que la CI échoue.
- **Limites** :
  - la purge dépend d'une planification que le lot 1 ne fait que documenter ;
  - le message d'une erreur 500 n'est plus dans le journal : pour déboguer, il faut reproduire l'erreur en développement ;
  - un compte avec énormément de tâches charge tout en mémoire pendant l'export ;
  - la durée des journaux sous un hébergeur reste à établir (CA110 et CA121, lot 2).
- **Risque** : sur un volume déjà existant, oublier `RESET BINARY LOGS AND GTIDS` laisse des fichiers `binlog.*` avec des lignes de comptes supprimés.

**À vérifier par un essai.** Essais 1, 2, 3, 7 et 8 faits le 2026-12-17 ; les autres demandent le code ou la nouvelle configuration.

| N° | Affirmation | Commande | Résultat attendu |
|---|---|---|---|
| 1 | Option MySQL 8.4 | `docker compose up -d --wait` puis `docker compose exec db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -N -e "SELECT @@log_bin"'` | `0` ; conteneur sain ; `php bin/phpunit` au vert. **Confirmé** (`pilote` et `pilote_test`, 237 tests) |
| 2 | Purge des anciens fichiers | Avant l'essai 1 : `RESET BINARY LOGS AND GTIDS` ; après : `docker compose exec db ls /var/lib/mysql` | Au plus un `binlog.000001` presque vide ; `SELECT COUNT(*) FROM pilote.app_user` inchangé. **Confirmé** : quatre fichiers (670 Mo) remplacés par un `binlog.000001` de 181 octets ; comptes inchangés |
| 3 | Sortie du logger par défaut | `php -r "var_dump(ini_get('error_log'));"` et `php bin/console debug:container logger` | Chaîne vide (terminal) et classe `Symfony\Component\HttpKernel\Log\Logger` ; sinon, ajouter ce fichier à la page et au registre. **Confirmé** (`C:\php84\php.ini`, `log_errors=1`, `error_log` vide ; pas de `var/log`) |
| 4 | `logger` redéfini en test et non remplacé par FrameworkBundle | `php bin/console debug:container logger --env=test` | Arguments `debug` et `var/log/test.log`. **Confirmé** le 2026-12-18 |
| 5 | Une 500 de `/api` n'est pas écrite une seconde fois par `ErrorListener` | Test fonctionnel de la tâche 4 (log `debug`) | Une seule ligne, sans message. **Confirmé** : `LogPrivacyTest` compte une seule ligne « Erreur interne » ; aucune ligne « Uncaught » pour `/api` |
| 6 | Le téléchargement par `blob:` respecte la CSP | Playwright : `page.waitForEvent('download')` | Fichier `mes-donnees.json` reçu, aucune violation CSP. **Confirmé** (`compte-export.spec.ts`, simulé et parcours réel) |
| 7 | `cache.rate_limiter` accepte `PruneableInterface` en `test` et en `dev` | `php bin/console lint:container` puis `php bin/console app:purge-expired` | Pas d'erreur ; code de sortie 0. **Confirmé en partie** : `FilesystemAdapter`, étiquette `cache.pool (pruneable: 1)` ; la commande reste à écrire ; `lint:container` sain en `dev`, `app:purge-expired --env=test` code 0 (pas lancée sur la base de dev) |
| 8 | Aucun cookie posé (`framework.session: true`) | Playwright, parcours réel : `context.cookies()` | Liste vide. **Confirmé** par le parcours réel (`context.cookies()` vide) et **par curl** : aucun `Set-Cookie` sur `/`, `/connexion`, `/api/tasks` ni sur une connexion refusée |

## 6. Tâches

Un agent à la fois, dans cet ordre. Chaque tâche backend se termine avec `php bin/phpunit` et `php bin/console lint:container` au vert, chaque tâche frontend avec `npm run build` au vert.

| N° | Rôle | Fichiers | CA | Critère de fin |
|---|---|---|---|---|
| 1 | devops-engineer | `compose.yaml` | 108 | `--disable-log-bin` ajouté ; essais 1 et 2 réussis et notés |
| 2 | documentation-agent | `docs/registre-traitements.md` (nouveau) | 128 à 130 | Une ligne par traitement (comptes, tâches, compteurs, journaux, journal binaire « désactivé », sauvegardes « aucune ») ; listes « Données traitées » et « Durées de conservation » ; « À compléter par la cliente » partout où il le faut ; exemples `example.com` |
| 3 | backend-developer | `src/Http/ClientIpKey.php`, `src/Controller/RegisterController.php`, `tests/Functional/RegisterTest.php` | 120 | Tests existants verts avec la clé calculée ; nouveau test : après inscription et connexion, aucun fichier de `var/cache/test/pools` ne contient `127.0.0.1` ni l'e-mail |
| 4 | backend-developer | `src/EventListener/ApiExceptionListener.php`, `config/services.yaml`, `tests/Functional/LogPrivacyTest.php` | 119 | Tests unitaire et fonctionnel décrits en section 3 ; essais 3, 4 et 5 notés |
| 5 | backend-developer | `config/packages/rate_limiter.yaml`, `src/Controller/AccountExportController.php`, `src/Repository/TaskRepository.php`, `tests/Functional/AccountExportTest.php` | 95 à 102 | 25 tâches exportées (au-delà de 20) ; compte sans tâche (`"tasks": []`) ; accents et `<b>` intacts ; ni `password`, ni `token`, ni données de l'autre compte ; 401 pour chaque cas de CA6 ; `?email=`/`?id=` sans effet ; en-têtes vérifiés ; base inchangée ; 6e demande en 429 |
| 6 | backend-developer | `src/Command/PurgeExpiredDataCommand.php`, `tests/Functional/PurgeExpiredCommandTest.php` | 109, 112 | `CommandTester` : jeton expiré supprimé, jeton valide gardé ; compteur expiré retiré du disque ; essai 7 |
| 7 | backend-developer | `src/Controller/WebAppController.php`, `tests/Functional/WebAppTest.php` | 86 | `/donnees-personnelles` en 200 avec les quatre en-têtes, sans session |
| 8 | frontend-developer | `assets/router.ts`, `assets/App.tsx`, `assets/components/Footer.tsx`, `assets/pages/PersonalData.tsx`, `assets/styles.css` | 86, 87, 89 à 94, 106 | Page et pied de page sur tous les écrans ; listes copiées du registre (tâche 2) ; 360 px sans défilement horizontal |
| 9 | frontend-developer | `assets/api.ts`, `assets/pages/Account.tsx`, `assets/pages/Register.tsx` | 88, 95, 103, 105 | Bouton d'export et textes en place ; types au vert ; essai 6 vérifié à la main |
| 10 | qa-engineer | `tests/web/support.ts`, `tests/web/node-shim.d.ts`, `tests/web/donnees-personnelles.spec.ts`, `tests/web/compte-export.spec.ts`, `tests/web/accessibilite.spec.ts`, `tests/web/parcours-reel.spec.ts` | 86 à 88, 93 à 95, 98, 99, 101 à 103, 105, 118, 130 | Simulation de `GET /api/account/export` ; comparaison page et registre ; téléchargement, 429, coupure et 401 ; lien au clavier à 360 px sur les sept écrans ; essais 6 et 8 ; parcours réel avec un export |
| 11 | documentation-agent | `README.md`, `CHANGELOG.md` | - | Page, route, codes, limite d'export, commande et sa planification, procédure du journal binaire décrites ; limite « journal binaire 30 jours » retirée, « RGPD reste à traiter » réécrite (lot 2 restant) |

Après les tâches 5 et 9 : relecture par code-reviewer et security-engineer, sans écriture. La relecture juridique de la page et du registre reste à la charge de la cliente avant l'ouverture au public (CA91, CA127, lot 2).
