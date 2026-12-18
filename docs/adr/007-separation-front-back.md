# ADR 007 - Séparation du frontend et du backend

## 1. Statut

Accepté le 2026-12-18 par la cliente (garde-fou mis à jour le même jour, tâche 0). Il remplace dans l'ADR [004](004-interface-web.md) les passages « Qui sert quoi », « Build non versionné », les en-têtes de la page (section « Session ») et la ligne PHPUnit « Routes de la page » du tableau des tests (tâche 11).

## 2. Contexte

Spécification : [007-separation-front-back.md](../specs/007-separation-front-back.md) (CA185 à CA224). Elle a été validée avec toutes les recommandations de sa section 5. Pour la question 4, l'écran retenu est « Page introuvable », qui existe déjà (`assets/components/NotFound.tsx`, route `not-found` de `assets/router.ts`).

Les ADR 001 à 006 restent en vigueur : jeton opaque d'une heure dans `Authorization`, erreurs `application/problem+json`, pas de cookie.

Situation actuelle :
- `src/Controller/WebAppController.php` sert la page et pose les quatre en-têtes ;
- `assets/api.ts` appelle des chemins relatifs (`/api/...`) ;
- Vite écrit dans `public/build/` ;
- Playwright lance `php -S` sur 8001 (`playwright.config.ts`, `tests/web/global-setup.ts`) ;
- les limiteurs sont de deux sortes : `registration`, `account_deletion` et `account_export` sont consommés dans les contrôleurs, `login_throttling` dans le pare-feu.

Contraintes :
- **un seul paquet nouveau**, `nelmio/cors-bundle` ;
- aucune migration ;
- aucune route d'API modifiée ;
- rien sur la production ;
- historique gardé par `git mv` ;
- contrôle CI `tests` inchangé de nom.

## 3. Décision

**Structure** (une seule tâche de déplacements, sans modification de contenu)

| Vers `backend/` | Vers `frontend/` | Reste à la racine |
|---|---|---|
| `bin/`, `config/`, `migrations/`, `src/`, `docker/`, `public/index.php`, `tests/Functional/`, `tests/Unit/`, `tests/bootstrap.php`, `composer.json`, `composer.lock`, `symfony.lock`, `phpunit.dist.xml`, `compose.yaml`, `.env.dist`, `README.md` (il contient la doc de l'API) | `assets/` vers `frontend/src/`, `tests/web/`, `public/favicon.ico` vers `frontend/public/`, `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `playwright.config.ts` | `docs/`, `.github/`, `CHANGELOG.md`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.gitleaks.toml` |

- Les chemins internes restent valables sans édition :
  - `bin/preparer-env.php` écrit dans `dirname(__DIR__)`, donc dans `backend/` ;
  - `compose.yaml` cite `.env.docker.local` et `./docker/...`, qui le suivent ;
  - `phpunit.dist.xml` cite `tests` et `src`, qui le suivent ;
  - `frontend/tests/web/tsconfig.json` étend `../../tsconfig.json`, qui le suit.
- Le nom de projet Compose (`name: symfony-pilote`) est fixe : le volume `symfony-pilote_db_data` est réutilisé (essai 16).
- **Le commit de déplacement ne contient que des renommages**, sinon Git peut ne plus reconnaître un fichier très modifié ensuite (`vite.config.ts`). **La pull request doit être fusionnée par « Create a merge commit », pas par « Squash »** : un squash fondrait déplacement et modifications en un seul commit (question 1).

**Backend : CORS avec `nelmio/cors-bundle`**

`backend/config/packages/nelmio_cors.yaml` :
- `defaults` vide ;
- un seul chemin `'^/api/'`, avec ces réglages :
  - `origin_regex: false` ;
  - `allow_origin: ['%env(cors_origin:CORS_ALLOW_ORIGIN)%']` ;
  - `allow_methods: [GET, POST, PATCH, DELETE]` ;
  - `allow_headers: [authorization, content-type]` ;
  - `expose_headers: [Retry-After]` (question 5 de la spec) ;
  - `allow_credentials: false` ;
  - `max_age: 600`.

**Fermé par défaut (CA199).** Le processeur de variable `backend/src/Cors/AllowedOriginEnvVarProcessor.php` (préfixe `cors_origin`, service sans état, configuré automatiquement) rend la valeur seulement si c'est une origine exacte :
- schéma `http` ou `https` ;
- un hôte, avec un port facultatif ;
- ni chemin (même `/`), ni requête, ni fragment, ni identifiants ;
- égale à l'origine qu'il reconstruit.

Dans tous les autres cas, il rend la sentinelle `closed: no origin allowed` (constante `CLOSED`), qu'aucun en-tête `Origin` ne peut égaler (réalisation : une valeur vide aurait laissé passer un en-tête `Origin:` vide, Nelmio comparant par `in_array`) : valeur absente ou vide, `*`, `null`, liste, `localhost:5173` sans schéma, `http://127.0.0.1:5173/`. Le paramètre `env(CORS_ALLOW_ORIGIN): ''` évite toute erreur si la variable manque. La valeur de développement `CORS_ALLOW_ORIGIN=http://127.0.0.1:5173` est écrite dans `backend/.env.dist` (CA193).

**Comportement attendu.** Le préflight est traité par l'écouteur de Nelmio sur `kernel.request`, avant le pare-feu et les contrôleurs (essai 3). Il n'exige donc pas de jeton, ne consomme aucun limiteur et n'écrit pas en base (CA194). Les en-têtes sont ajoutés sur `kernel.response`, donc aussi aux 401, 404, 409, 422, 429 et 500 produites par le pare-feu ou `ApiExceptionListener` (CA196, essai 5). **Plan B** si un préflight refusé garde `Access-Control-Allow-Methods/Headers` (essai 4, CA195) : un écouteur `backend/src/EventListener/CorsRefusalListener.php` d'environ 20 lignes retire tout `Access-Control-Allow-*` quand `Origin` n'est pas l'origine autorisée (question 2).

**Backend : retrait de la page.** `WebAppController.php` et `WebAppTest.php` sont supprimés. Les neuf adresses du CA206 répondent alors 404, sans aucun autre changement. `security.yaml` reste inchangé.

**Frontend**

- **`frontend/index.html`** (nouveau) : contenu de `WebAppController::PAGE`, avec `<script type="module" src="/src/main.tsx">`, sans script ni style en ligne.
- **Build** :
  - `base: '/'`, `outDir: 'dist'` (question 7), `publicDir: 'public'` pour `favicon.ico`, `sourcemap: false` ;
  - noms de fichiers à empreinte par défaut : les noms fixes ne servaient qu'à `php -S`.
  - `frontend/dist/` et `frontend/dist-test/` ne sont pas versionnés. `backend/public/` ne contient que `index.php` (CA188).
- **Adresse de l'API (CA189 à CA191)** :
  - le réglage `VITE_API_URL` est lu par `loadEnv(mode, process.cwd(), 'VITE_')`, depuis `frontend/.env.local` (non versionné) ou l'environnement ;
  - exemple versionné : `frontend/.env.example` ;
  - variable absente : `http://127.0.0.1:8000`. Variable présente mais vide ou invalide : `vite.config.ts` lève une erreur qui nomme `VITE_API_URL` et donne un exemple. Le contrôle s'applique donc à `vite`, `vite build` et `vite preview` ;
  - la règle de validation est celle du backend (origine exacte) ;
  - la valeur validée est injectée par `define: { __API_ORIGIN__: JSON.stringify(origine) }` et déclarée dans `frontend/src/env.d.ts`. Le code n'utilise jamais `import.meta.env.VITE_API_URL` brut ;
  - `frontend/src/api.ts` reste le seul appel à `fetch` : `fetch(__API_ORIGIN__ + options.path, { ..., credentials: 'omit' })`. Tous les appels passent par lui, y compris la déconnexion et l'export (CA190).
- **En-têtes (CA201 à CA205)** :
  - un module pur `frontend/config/security.ts`, sans import de Vite, exporte `readApiOrigin(raw)` et `securityHeaders(apiOrigin, mode: 'strict' | 'dev')` ;
  - `vite.config.ts` les applique à `preview.headers` (strict) et `server.headers` (dev) ;
  - le module est testé par Playwright sans lancer de serveur. Aucun plugin et aucun paquet ne sont ajoutés. Si l'essai 8 ou 9 montre qu'un en-tête manque sur une réponse, un plugin d'une vingtaine de lignes est écrit dans `vite.config.ts`, avec les hooks `configureServer` et `configurePreviewServer` et `res.setHeader`.
  - **Strict** (aperçu du build et tests) : CSP de l'ADR 004 où `connect-src 'self'` devient `connect-src 'self' <origine API>`, plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` et `Cache-Control: no-store`.
  - **Développement, assouplissement maximal permis** : `style-src` reçoit `'unsafe-inline'` (CSS injecté par le client Vite), et rien d'autre : l'essai 10 a montré que le WebSocket du rechargement à chaud passe avec `connect-src 'self'` dans Chrome ; `ws://127.0.0.1:5173` ne s'ajoute que si une violation apparaît. `script-src` reste `'self'` : sans `@vitejs/plugin-react`, Vite n'injecte aucun script en ligne (essai 10). Si l'essai 10 montre qu'il faut toucher `script-src`, on ne l'assouplit pas : `npm run dev` revient à `vite build --watch` avec l'aperçu, comme le prévoit la question 3 de la spec.
- **Serveurs** : `server` et `preview` sur `127.0.0.1:5173` avec `strictPort`. Les deux ne tournent jamais en même temps, et l'origine CORS par défaut convient donc aux deux. L'aperçu renvoie `index.html` pour toute adresse : `/taches/12` rechargée fonctionne, et une adresse inconnue affiche « Page introuvable » avec un statut 200 (CA207, CA208).
- **Scripts `package.json`** :
  - `dev` : `vite` ;
  - `build` : `tsc --noEmit && vite build` ;
  - `preview` : `vite preview` ;
  - `test:web` : `tsc -p tests/web/tsconfig.json && playwright test` ;
  - `test:web:simule` : `playwright test -c playwright.simule.config.ts`.

  Le champ `name` ne change pas, donc `package-lock.json` non plus.
- **`tsconfig.json`** : `include: ["src", "config"]`.

**Tests**

| Où | Quoi | CA |
|---|---|---|
| `backend/tests/Functional/CorsTest.php` | Origine autorisée sur 200 et sur 401, 404, 409, 422, 429 (`Expose-Headers: Retry-After`) et 500 (exception levée après l'écouteur de Nelmio, pas à la priorité 1000) : `Access-Control-Allow-Origin` exact, `Vary` contient `Origin`, pas de `Allow-Credentials`. Préflight sans jeton : succès, corps vide, méthodes, en-têtes et `Max-Age`. Six préflights sur `/api/register`, `/api/login`, `/api/account/delete` et `/api/account/export`, puis un vrai appel qui n'est pas en 429 ; nombre de lignes en base inchangé. Origines refusées (`:5174`, `localhost`, `null`, `https`) : aucun `Access-Control-Allow-*`, et toujours 401 sans jeton. Configuration vide (essai 7). | 193 à 200 |
| `backend/tests/Unit/Cors/AllowedOriginEnvVarProcessorTest.php` | Valeurs valides et refusées de la liste ci-dessus | 199 |
| `backend/tests/Functional/ApiErrorTest.php` | Les neuf adresses du CA206 en 404 ; `/hors-api` inchangé | 206 |
| Playwright, `playwright.config.ts` | Deux `webServer`. L'API : `php -d variables_order=EGPCS -S 127.0.0.1:8001 -t public`, `cwd: '../backend'`, `env: { APP_ENV: 'test', CORS_ALLOW_ORIGIN: 'http://127.0.0.1:4173' }`, prête quand `url: .../api/tasks` répond 401. Le frontend : `vite build --outDir dist-test && vite preview --outDir dist-test --port 4173 --strictPort` avec `VITE_API_URL=http://127.0.0.1:8001`, `timeout` de 120 s. `baseURL` vaut `http://127.0.0.1:4173`. `global-setup.ts` garde le contrôle `/_error/500` → 404. | 203, 207, 208, 210, 211 |
| `playwright.simule.config.ts` (nouveau) | Reprend la config sans le serveur d'API, sans `globalSetup` et sans `parcours-reel.spec.ts` : ni base ni PHP | 211 |
| `support.ts` | La simulation intercepte `/api/` sur l'origine de l'API. Elle ajoute à chaque réponse les en-têtes CORS du backend et répond aux préflights s'ils lui parviennent (essai 14). | 192, 197 |
| `parcours-reel.spec.ts` | Appels directs par un `APIRequestContext` dont la `baseURL` est 8001. `php bin/console` est lancé avec `cwd: '../backend'`. Le test vérifie que les appels du navigateur vont tous à 8001 et aucun à 4173, et que `Access-Control-Allow-Origin` est présent ; la déconnexion `keepalive` répond 204 (essai 15). | 190, 211, 218 |
| `securite.spec.ts`, `configuration.spec.ts` (nouveau) | En-têtes de l'aperçu sur les neuf adresses et sur une adresse inconnue, pas de script en ligne. Tests de `config/security.ts` : valeurs refusées (CA191), CSP stricte sans `'unsafe-inline'` ni `ws:`, `connect-src` égal à `'self'` plus l'origine, assouplissement du dev limité à la liste ci-dessus. | 191, 201 à 205 |

**PHPUnit et le parcours réel ne tournent jamais en même temps.** Ils partagent `pilote_test`.

**CI** (`ci.yml`) : job `tests` inchangé de nom. Étapes dans l'ordre (CA213) :
1. dans `backend/` : `composer install`, `lint:yaml config compose.yaml ../.github`, `lint:container`, PHPUnit, `doctrine:schema:validate --env=test` ;
2. dans `frontend/` : `setup-node` (`cache-dependency-path: frontend/package-lock.json`), `npm ci --ignore-scripts`, `npm run build` (types et build), `npm run test:web`.

`securite.yml` : `composer audit --locked` dans `backend/` et `npm audit --audit-level=low` dans `frontend/`, avec les mêmes seuils ; gitleaks reste inchangé sur tout le dépôt (CA214). Aucun secret n'est ajouté : `CORS_ALLOW_ORIGIN` est une origine publique, passée par Playwright.

**`.gitignore`** : les règles d'environnement ne sont plus ancrées à la racine. Elles s'appliquent donc à tous les niveaux : `.env`, `.env.*`, `!.env.dist`, `!.env.example`. S'y ajoutent `/backend/{vendor,var,.phpunit.cache}/`, `/backend/phpunit.xml`, `/backend/public/bundles/`, `/frontend/{node_modules,dist,dist-test,test-results,playwright-report}/`. Les anciennes lignes racine restent tant que les fichiers locaux n'ont pas été déplacés.

**Tests retirés ou modifiés (CA216)**

| Test | Sort | Raison |
|---|---|---|
| `WebAppTest` (7 méthodes) | Retiré | Symfony ne sert plus de page (CA206). Repris côté frontend : en-têtes, pas de script en ligne, pas de cookie (`securite.spec.ts`). « Seul GET accepté » et « rien de la requête dans la page » n'ont plus d'objet avec un fichier statique. |
| `securite.spec.ts` « essai 1 » (`/build/app.js`) | Modifié | Les fichiers sont dans `/assets/<nom à empreinte>.js` ; un fichier absent n'est pas servi comme JavaScript (essai 9) |
| `securite.spec.ts` « Page servie par Symfony » | Modifié | Même contrôle sur l'aperçu, avec le nouveau `connect-src` |
| `taches.spec.ts` « `/taches/abc` en 404 » | Modifié | Désormais 200 et écran « Page introuvable » (CA208, question 4) |
| `donnees-personnelles.spec.ts` | Modifié | Registre lu dans `../docs/`. Les origines attendues sont l'aperçu et l'API. |

## 4. Alternatives écartées

- **Proxy de Vite vers l'API (même origine)** : il éviterait CORS, mais il masque le vrai fonctionnement entre deux origines, et la cliente a choisi deux serveurs avec CORS.
- **CORS écrit à la main dans `src/`** : aucun paquet, mais plus de code à maintenir. La cliente a choisi Nelmio.
- **`origin_regex` ou liste d'origines** : la question 2 de la spec retient une seule origine exacte. La valeur que la recette Flex propose (expression qui accepte tous les ports de `localhost`) est écartée.
- **Fichier de configuration lu à l'exécution pour l'adresse de l'API** : utile seulement pour déployer un même build à plusieurs adresses (question 1 de la spec).
- **Plugin npm pour la CSP, ou `@vitejs/plugin-react`** : des paquets en plus, et le second ajoute un script en ligne.
- **Garder `WebAppController`** : contraire à S34.
- **Copier au lieu de `git mv`, ou déplacer et modifier dans le même commit** : historique perdu (CA219).
- **Deux jobs de CI parallèles** : PHPUnit et le parcours réel se disputeraient `pilote_test`, et le contrôle obligatoire changerait.
- **Variable d'environnement dans un script npm pour les tests simulés** : non portable entre Windows et Linux sans `cross-env`. Un second fichier de configuration suffit.

## 5. Conséquences

- **Avantages** :
  - deux applications autonomes, et une API seule ;
  - une seule origine autorisée, fermée par défaut ;
  - CSP stricte là où les tests font foi ;
  - un seul paquet ;
  - aucun changement de route ni de base.
- **Limites** :
  - une adresse inconnue du frontend répond 200 avec l'écran « Page introuvable » (question 4, acceptée) ;
  - les sessions ouvertes sur `:8000` sont perdues une fois (CA218) ;
  - `localhost:5173` est refusé ;
  - la CSP de développement est assouplie (un seul ajout, `style-src 'unsafe-inline'`, essai 10, listé dans le README du frontend) ;
  - le parcours réel exige PHP, MySQL et le backend ;
  - `vite preview` n'est pas un serveur de production ;
  - le build de test (`dist-test/`) refait une compilation à chaque `test:web`.
- **Risques** :
  - fusion par squash (question 1) ;
  - fichiers locaux non suivis restés à la racine (`.env.local`, `.env.test.local`, `.env.docker.local`, `vendor/`, `var/`, `node_modules/`, `public/build/`). `git mv` ne les déplace pas, et un `.env.local` posé dans `backend/` avant la tâche 2 ne serait pas ignoré ;
  - la recette Flex de Nelmio peut écrire son expression dans `.env.dist`, ou créer un `backend/.env` qui masquerait `.env.dist` (essai 2) ;
  - le garde-fou (`~/.claude/hooks/guard.js`) limite les rôles à des chemins racine (`^tests/`, `^migrations/`, `^README\.md$`…), ce qui bloquerait les tâches 7 à 9 (tâche 0) ;
  - la CI échoue sur le commit de déplacement seul : c'est attendu, la PR fait foi.

**À vérifier par un essai.** Les essais 1, 8 à 11 et la première partie du 12 ont été faits par la session principale le 2026-12-18, sur une copie jetable du dépôt et sans installation ; les essais 2 à 7 et 13 à 16 pendant la réalisation ; résultats dans la dernière colonne. Restent la seconde partie du 12 (après la fusion) et le 17 (CI de la pull request).

| N° | Affirmation | Commande | Résultat attendu |
|---|---|---|---|
| 1 | Version stable de `nelmio/cors-bundle` compatible Symfony 7.4 et 8 | Dans `backend/` : `composer show -a nelmio/cors-bundle`, puis `composer require nelmio/cors-bundle:^<version> --dry-run` | Version 2.x stable dont les contraintes acceptent `^7.4` et `^8.0` ; aucun autre paquet nouveau **Confirmé** le 2026-12-18 : `composer show -a` donne 2.6.1 (dernière stable) ; contraintes `symfony/framework-bundle ^5.4 || ^6.0 || ^7.0 || ^8.0` et `psr/log ^1 || ^2 || ^3`, `psr/log` déjà installé : aucun autre paquet. Le `--dry-run` reste à faire à la tâche 4. |
| 2 | Effets de la recette Flex | `git status` après l'installation ; existence de `backend/.env` (vérifiée par la cliente) | `bundles.php`, `nelmio_cors.yaml`, `symfony.lock`, `composer.*` modifiés ; pas de `backend/.env` créé, sinon il est supprimé ; l'expression de la recette est remplacée par l'origine exacte **Confirmé** : la recette a modifié `bundles.php`, `symfony.lock`, `composer.*`, `reference.php`, créé `nelmio_cors.yaml` et écrit sa regex dans le modèle versionné **et** dans le fichier d'environnement local de la cliente (valeur effective vue par `debug:container --env-var`) ; aucun nouveau fichier d'environnement créé. Le modèle a été corrigé à la tâche 5, la cliente a corrigé son fichier local ; valeur effective ensuite : `http://127.0.0.1:5173`. |
| 3 | Le préflight passe avant le pare-feu et les limiteurs | `curl.exe -i -X OPTIONS http://127.0.0.1:8000/api/register -H "Origin: http://127.0.0.1:5173" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"` six fois, puis un vrai `POST` ; de même sur `/api/login` et sur `/api/tasks` sans jeton | Préflights en 2xx, corps vide, jamais 401 ni 429 ; le `POST` suivant n'est pas en 429 ; `debug:event-dispatcher kernel.request` montre Nelmio avant `security.firewall` **Confirmé** : Nelmio à la priorité 250 sur `kernel.request`, avant le pare-feu (8) ; 18 préflights (6 par route) en 200 sans corps, jamais 401 ni 429, puis `POST /api/register` en 201. `CorsTest` le prouve avec un compte créé avant les préflights : aucun contrôleur atteint, aucune ligne écrite, limites d'export, de suppression, de connexion et d'inscription intactes (5 puis 429). |
| 4 | Préflight refusé sans `Access-Control-Allow-*` | Même commande avec `Origin: http://localhost:5173` | Aucun en-tête `Access-Control-Allow-*`, sinon plan B (question 2) **Plan B nécessaire** : Nelmio laisse `Access-Control-Allow-Methods` et `-Headers` sur un préflight refusé. Écouteur `CorsResponseListener` (nom retenu, il ajoute aussi `Vary: Origin`, que Nelmio ne pose pas sur les réponses non cacheables) : retire tout `Access-Control-Allow-*` d'un préflight refusé et de toute requête dont `Origin` est vide ou égal à la sentinelle. |
| 5 | En-têtes CORS sur les erreurs et les exceptions | `curl.exe -i` avec `Origin` sur `/api/tasks` sans jeton, `/api/tasks/999999` avec jeton, un 422 et un 409 ; 500 et 429 par `CorsTest` | `Access-Control-Allow-Origin` exact et `Vary: Origin` sur toutes ; `Access-Control-Expose-Headers: Retry-After` **Confirmé** : `Access-Control-Allow-Origin` exact et `Vary: Origin` sur 200, 401, 404, 409, 422, 429 (avec `Access-Control-Expose-Headers: retry-after`, en minuscules) et 500 ; jamais `Allow-Credentials`. |
| 6 | `%env(cors_origin:...)%` accepté par Nelmio | `php bin/console lint:container` ; `debug:config nelmio_cors` ; requêtes avec `CORS_ALLOW_ORIGIN` égal à `''`, `*`, `http://127.0.0.1:5173/` | Conteneur valide ; aucun `Access-Control-Allow-Origin` pour les trois valeurs **Confirmé** : `lint:container` valide, `debug:config` montre `%env(cors_origin:CORS_ALLOW_ORIGIN)%` ; valeur vide, `*`, barre finale, liste, regex, majuscules, port par défaut explicite et port 0 ne donnent aucun en-tête CORS. |
| 7 | Une variable changée dans `$_SERVER` et `$_ENV` est relue au redémarrage du noyau de test | Test de `CorsTest` avec `CORS_ALLOW_ORIGIN=''` | Aucun en-tête CORS ; sinon, CA199 est couvert par le test unitaire et l'essai 6 **Confirmé** : la valeur modifiée dans `$_ENV` et `$_SERVER` est relue au redémarrage du noyau de test. |
| 8 | `server.headers` s'applique à `index.html` et au repli SPA en dev | `npm run dev`, puis `curl.exe -I http://127.0.0.1:5173/taches/12` | 200 `text/html`, avec les quatre en-têtes et la CSP de dev **Confirmé** (copie jetable, configuration d'essai) : `/taches/12` en 200 `text/html` avec les quatre en-têtes ; seuls scripts de la page : `/@vite/client` et `/src/main.tsx` (aucun script en ligne). |
| 9 | `preview.headers` s'applique à toutes les réponses, et la CSP stricte n'hérite pas de `server.headers` | `npm run build`, `npm run preview`, puis `curl.exe -I` sur `/taches/12`, `/assets/<fichier>.js`, `/assets/absent.js` ; `vite preview --port 4173` | Quatre en-têtes, CSP stricte ; fichier absent pas servi comme JavaScript ; l'option de port en ligne de commande l'emporte **Confirmé** : `vite preview --port 4173` écoute bien sur 4173 malgré `preview.port: 5173` ; les quatre en-têtes et la CSP stricte sur `/taches/12`, `/assets/<fichier>.js` (`text/javascript`) et `/assets/absent.js` (servi en `text/html`, donc pas comme JavaScript, avec `nosniff`) ; tous les écrans parcourus dans Chrome sans aucune violation de CSP. |
| 10 | Pas de script en ligne de Vite en dev ; assouplissements nécessaires | Ouvrir chaque écran sur `npm run dev`, console ouverte, d'abord avec la CSP stricte | Seules violations : style injecté et WebSocket ; aucune sur `script-src` **Confirmé** : avec la CSP stricte en dev, tous les écrans parcourus ; une seule sorte de violation, `style-src` (style en ligne injecté par Vite) ; aucune sur `script-src` ni sur le WebSocket (`connect-src 'self'` le couvre dans Chrome). Assouplissement de dev réduit à `style-src 'unsafe-inline'` ; `ws://127.0.0.1:5173` à n'ajouter que si une violation apparaît. |
| 11 | Validation de `VITE_API_URL` au build et au lancement, et lecture de l'environnement par `loadEnv` | `$env:VITE_API_URL='ftp://x'; npm run build`, puis `''`, puis `npm run dev` ; variable retirée, puis `npm run build` et recherche de `127.0.0.1:8000` dans `dist/` | Échec qui nomme `VITE_API_URL` ; vide distinct d'absent ; valeur par défaut présente ; aucun `import.meta.env.VITE_API_URL` dans `src/` **Confirmé en partie** : avec la validation dans `vite.config.ts`, `VITE_API_URL=ftp://x` et `VITE_API_URL=` (vide) font échouer `vite build` (code 1) avec un message qui nomme `VITE_API_URL` ; absent, le build passe. La présence de `127.0.0.1:8000` dans `dist/` se vérifie à la tâche 6. |
| 12 | `git mv` et `--follow` | Après la tâche 1 : `git show --stat -M --summary HEAD`. Après la fusion : `git log --follow --oneline -- frontend/src/api.ts` et `-- backend/src/Controller/LabelController.php` | Uniquement des `rename (100%)` ; commits d'avant la séparation listés **Confirmé, première partie** (copie jetable) : `git mv` des dossiers de la section 3 puis commit : 155 lignes `rename (100%)`, aucune création ni suppression ; `git log --follow` retrouve 6 commits pour `frontend/src/api.ts` et 3 pour `backend/src/Controller/LabelController.php`. La seconde partie (après fusion sans squash) reste à faire. |
| 13 | Ordre de démarrage avec deux `webServer` | `npm run test:web` | Les deux serveurs sont prêts (401 accepté pour l'API) avant `globalSetup` ; l'API hérite de `APP_SECRET` et `DATABASE_URL` ; arrêt si `/_error/500` ne répond pas 404 **Confirmé** : les deux serveurs (API prête sur `/api/tasks` en 401, aperçu) démarrent avant `globalSetup` ; `/_error/500` en 404. Configuration commune dans `frontend/playwright.commun.config.ts` (nouveau). |
| 14 | `page.route` et CORS entre origines | `npm run test:web:simule` | Aucune erreur CORS en console ; noter si les préflights sont interceptés **Confirmé** : aucune erreur CORS en console ; `page.route` ne voit aucun préflight (Chrome ne les lui passe pas) ; la simulation sait les traiter (test « essai 14 »). |
| 15 | Déconnexion `keepalive` avec préflight dans Chrome | Parcours réel | `/api/logout` en 204, puis le jeton donne 401 **Confirmé** : `/api/logout` en 204 avec `Access-Control-Allow-Origin` de l'aperçu, puis le jeton donne 401 (aussi vérifié à la main entre :5173 et :8001). |
| 16 | Volume MySQL conservé | `docker compose -f backend/compose.yaml up -d`, puis `docker volume ls` | Même volume `symfony-pilote_db_data`, données présentes **Confirmé** : `docker compose ps` depuis `backend/` retrouve le conteneur `symfony-pilote-db-1` et ses données ; PHPUnit et `doctrine:schema:validate` passent. |
| 17 | CI | Pull request | `tests`, `audit des paquets`, `audit des paquets npm` et `recherche de secrets` au vert ; cache npm fondé sur `frontend/package-lock.json` |

## 6. Tâches

Dans cet ordre, un agent à la fois, après l'accord de la cliente. La tâche 1 déplace des fichiers sans en modifier le contenu. Ensuite, aucun fichier n'est modifié par deux tâches. Chaque tâche backend finit avec `php bin/phpunit` et `lint:container` au vert ; chaque tâche frontend finit avec `npm run build` au vert.

| N° | Rôle | Fichiers | CA | Critère de fin |
|---|---|---|---|---|
| 0 | Cliente (modification des garde-fous) | `~/.claude/hooks/guard.js` (`ROLE_WRITE`), `~/.claude/agents/database-engineer.md` | - | `database-engineer` : `^backend/(migrations/\|src/(Entity\|Repository)/)`. `qa-engineer` : `^(backend\|frontend)/tests/`, `^backend/phpunit[^/]*$`, `^frontend/playwright[^/]*\.config\.[jt]s$`. `devops-engineer` : `^backend/docker/`, `^backend/(docker-)?compose[^/]*\.ya?ml$`, `.github` inchangé. `documentation-agent` : `^((backend\|frontend)/)?README\.md$`, en plus de `docs/` et `CHANGELOG.md`. |
| 1 | Session principale | Déplacements de la section 3, par `git mv` seulement, puis un commit qui ne contient qu'eux | 185, 219 | Essai 12, première partie : 100 % de renommages ; racine conforme au tableau |
| 2 | backend-developer | `.gitignore` | 188, 215 | Règles de la section 3. La cliente vérifie `git check-ignore -v` sur les fichiers locaux des deux dossiers ; `.env.dist` et `.env.example` ne sont pas ignorés |
| 3 | Cliente | Fichiers locaux | 186 | `.env.local`, `.env.test.local` et `.env.docker.local` déplacés dans `backend/` ; `vendor/`, `var/`, `node_modules/` et `public/build/` de la racine supprimés ; `composer install` dans `backend/`, `npm ci --ignore-scripts` dans `frontend/` ; `git status` sans fichier non suivi ; essai 16 |
| 4 | Session principale | `backend/composer.{json,lock}`, `backend/symfony.lock`, `backend/config/bundles.php`, fichier de la recette | - | Essais 1 et 2 ; `composer audit` au vert |
| 5 | backend-developer | `backend/config/packages/nelmio_cors.yaml`, `backend/config/services.yaml` (paramètre `env(CORS_ALLOW_ORIGIN)`), `backend/.env.dist` (une ligne), `backend/src/Cors/AllowedOriginEnvVarProcessor.php` (nouveau), `backend/src/EventListener/CorsRefusalListener.php` (seulement pour le plan B), suppression de `backend/src/Controller/WebAppController.php` et `backend/tests/Functional/WebAppTest.php`, `backend/tests/Functional/{CorsTest,ApiErrorTest}.php`, `backend/tests/Unit/Cors/AllowedOriginEnvVarProcessorTest.php` | 186, 193 à 200, 206, 209, 212, 217 | Tests de la section 3 au vert ; essais 3 à 7 notés ; mutation à la main : `allow_origin: ['*']` ou processeur qui laisse passer `*`, et un test échoue |
| 6 | frontend-developer | `frontend/index.html` (nouveau), `frontend/config/security.ts` (nouveau), `frontend/vite.config.ts`, `frontend/package.json`, `frontend/tsconfig.json`, `frontend/src/api.ts`, `frontend/src/env.d.ts` (nouveau), `frontend/.env.example` (nouveau) | 185, 187 à 191, 201, 202, 204, 207, 208 | Essais 8 à 11 ; `dist/` ne contient que `index.html`, `favicon.ico` et `assets/` ; tous les écrans ouverts sur `:5173` avec l'API de `:8000`, puis API arrêtée : « service injoignable » (CA187) |
| 7 | qa-engineer | `frontend/playwright.config.ts`, `frontend/playwright.simule.config.ts` (nouveau), `frontend/tests/web/*` (dont `configuration.spec.ts`, nouveau, et `tsconfig.json` si besoin) | 190 à 192, 197, 201 à 205, 207, 208, 210, 211, 216, 218, 220 | `npm run test:web` et `npm run test:web:simule` au vert, jamais en même temps que PHPUnit ; essais 13 à 15 ; tableau CA → test et tableau des tests retirés rendus |
| 8 | devops-engineer | `.github/workflows/{ci,securite}.yml` | 213 à 215 | Essai 17 |
| 9 | documentation-agent | `README.md` (nouveau, une page), `backend/README.md`, `frontend/README.md` (nouveau), `CHANGELOG.md` | 221 à 224 | Contenu des CA221 à CA223, dont l'assouplissement du dev, `localhost` refusé, la fusion sans squash et la reconnexion unique ; aucun lien vers `public/build` ni `assets/` ; liens vers `docs/` valides ; CA224 suivi à la main sur un clone propre |
| 10 | Session principale | - | 216, 217 | Comparaison avant et après sur `/api` (`curl.exe -i` sur chaque route du README) : seules différences, les en-têtes CORS |
| 11 | software-architect | `docs/adr/004-interface-web.md` (statut seulement) | - | Statut « remplacé en partie par l'ADR 007 », avec la liste des passages |

Après la tâche 6, puis après la tâche 7 : relecture par code-reviewer et security-engineer, sans écriture. La seconde vérifie surtout :
- le refus de `*` ;
- l'absence de `Allow-Credentials` ;
- la CSP stricte en aperçu ;
- le jeton jamais dans une adresse.

Un défaut trouvé revient à l'auteur du fichier.

**Questions à la cliente**
1. **Mode de fusion de la PR** : recommandation « Create a merge commit » pour cette PR. Un squash peut couper `git log --follow` sur les fichiers très modifiés (CA219).
2. **Plan B CORS** : si Nelmio laisse `Access-Control-Allow-Methods/Headers` sur un préflight refusé, la recommandation est l'écouteur de 20 lignes plutôt qu'un assouplissement du CA195. Ces en-têtes ne sont pas dangereux sans `Allow-Origin`, mais le critère est explicite.
3. **Garde-fou** (tâche 0) : recommandation d'accepter les expressions proposées, qui ne donnent à aucun rôle plus de droits qu'aujourd'hui.

## 7. Bilan de la réalisation (2026-12-18)

- Tâche 10 (CA217) : `git diff main:<dossier> HEAD:backend/<dossier>` sur `src`, `config`, `migrations` et les tests : seules différences, le retrait de `WebAppController` et de `WebAppTest`, le processeur et l'écouteur CORS, la configuration de Nelmio et le motif du pare-feu `dev` ; aucun contrôleur, service, migration ni test existant de l'API modifié (hors ajouts à `ApiErrorTest`). PHPUnit : 516 tests ; Playwright : 283 tests (280 en simulé).
- Écarts au plan, sans changement de comportement : écouteur `CorsResponseListener` (et non `CorsRefusalListener`) ; sentinelle non vide au lieu de la valeur vide ; `frontend/playwright.commun.config.ts` ajouté ; `frontend/tsconfig.json` inclut `vite.config.ts` avec `allowImportingTsExtensions` (pas de `@types/node`) ; `test:web:simule` vérifie aussi les types.
- Limites laissées pour un futur hébergement (hors périmètre, notées dans `frontend/README.md`) : en-têtes posés seulement par les serveurs Vite ; `http:` accepté pour l'API ; pas de `Permissions-Policy`.
