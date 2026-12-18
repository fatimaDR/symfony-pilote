# ADR 004 - Interface web

## 1. Statut

Accepté par la cliente le 2026-12-17, avec les paquets de la section 3 et trois limites de la section 5 (onglet dupliqué, déconnexion sans réseau, coupure pendant une création).

Remplacé en partie le 2026-12-18 par l'ADR [007](007-separation-front-back.md) (séparation du frontend et du backend) : les passages « Qui sert quoi », « Build non versionné », les en-têtes de la page (section « Session ») et la ligne PHPUnit « Routes de la page » du tableau des tests ne s'appliquent plus. Le reste (écrans, session, messages, accessibilité) reste valable.

## 2. Contexte

Spécification : [004-interface-web.md](../specs/004-interface-web.md) (CA50 à CA85). Les ADR [001](001-api-gestion-taches.md) à [003](003-suppression-compte.md) restent en vigueur : jeton opaque d'une heure dans l'en-tête `Authorization`, erreurs en `application/problem+json`. Le dépôt est public, le PC a 7,8 Go de RAM, le serveur est `php -S 127.0.0.1:8000 -t public`. Il n'y a ni Twig ni fichier web (`public/` ne contient que `index.php`). **L'API, `security.yaml` et la base ne changent pas.**

## 3. Décision

**React et TypeScript strict, compilés par Vite, servis par Symfony à la même adresse que l'API.** Du JavaScript sans framework suffirait, sans paquet ni compilation : c'est l'option la plus légère. React l'emporte parce que la difficulté est dans les états (chargement, erreurs par champ, saisie conservée, session expirée) sur cinq écrans, qu'il échappe le texte par défaut (CA82), et que l'agent frontend y est spécialisé. Le prix est une étape de compilation et des paquets à surveiller.

**Paquets** (versions exactes, `package-lock.json` versionné)

| Paquet | Raison |
|---|---|
| `react`, `react-dom` 19.3.1 | Interface ; seuls paquets envoyés au navigateur |
| `vite` 8.4.4 | Compile et regroupe les fichiers |
| `typescript` 7.0.2, `@types/react` 19.3.4, `@types/react-dom` 19.3.0 | Contrôle des types |
| `@playwright/test` 1.66.0 | Tests dans un vrai navigateur, celui déjà installé (`channel: 'chrome'`, sur le PC comme en CI), donc sans téléchargement (essai 3) |

Pas de routeur ni de bibliothèque de formulaires ou de requêtes : quelques routes et `fetch` suffisent.

**Qui sert quoi**
- `src/Controller/WebAppController.php` renvoie une page HTML fixe qui charge `/build/app.js` et `/build/app.css`. Ses routes sont une liste fermée : `/`, `/connexion`, `/inscription`, `/compte`, `/taches`, `/taches/{id}` (dont `/taches/nouvelle`). Une autre adresse reste en 404, comme l'exige `ApiErrorTest` (`/hors-api`).
- **`/taches/12` rechargée** : aucun fichier ne correspond, donc `php -S` remonte jusqu'à `public/index.php`, comme il le fait déjà pour `/api/tasks/1`. Symfony renvoie la page, puis React lit l'adresse et appelle l'API. Sans session, il affiche la connexion (CA54) ; en 404, « tâche introuvable » (CA72).
- **`/build/app.js`** : fichier existant, envoyé directement par `php -S`, sans passer par Symfony. Un fichier absent dont le nom contient un point donne le 404 de PHP.
- **Développement** : même serveur, même adresse. `npm run dev` lance `vite build --watch`, qui réécrit `public/build/` ; on recharge la page à la main. Pas de second serveur, de proxy ni de CSP affaiblie.
- **Vite** : `base: '/build/'`, `outDir: 'public/build'`, entrée `assets/main.tsx`, noms fixes, sans source map. **`publicDir: false` est obligatoire** : sinon Vite copie `public/`, donc `index.php`, dans `public/build/`.

**Build non versionné** : `public/build/` et `node_modules/` vont dans `.gitignore`. L'installation demande donc Node 26 et `npm ci`, puis `npm run build` (`tsc --noEmit && vite build`). En CI, ces étapes s'ajoutent au job existant, dont le nom `tests` ne change pas : il reste le contrôle obligatoire.

**Session**
- Le jeton et son heure d'expiration sont dans `sessionStorage` : conservés au rechargement, absents d'un nouvel onglet (CA58). Une session dont l'heure est dépassée est effacée au chargement ; l'API reste seule juge.
- **XSS** : un script injecté pourrait lire ce jeton. Protections : CSP ci-dessous, aucun script tiers, pas de `dangerouslySetInnerHTML`, d'`innerHTML` ni de lien construit avec une saisie, jeton limité à une heure et révocable. Le jeton ne va jamais dans une adresse, un message ou la console.
- **En-têtes**, posés par `WebAppController` sur la page, car `php -S` n'en ajoute pas aux fichiers :
  - `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`
  - `form-action 'none'` empêche un formulaire d'envoyer un mot de passe dans l'adresse si le script ne répond pas. Aucun `index.html` n'est mis dans `public/` : il serait servi sans ces en-têtes.
- **Déconnexion** : le jeton et les données sont effacés d'abord, la page est remplacée par la connexion, puis `POST /api/logout` part sans être attendu ; son échec est ignoré (CA57). « Précédent » relance le contrôle de session, donc affiche la connexion (CA56). Le contrôle est refait sur `pageshow`, au cas où le navigateur ressort une page gardée en mémoire. Les requêtes en cours sont annulées.
- **Retour après expiration** : l'adresse demandée (filtre et page compris) est gardée en mémoire, pas dans l'URL, ce qui évite une redirection piégée.

**Erreurs** : un seul client HTTP (`assets/api.ts`, avec `cache: 'no-store'`) les classe. L'interface affiche les `violations` de l'API et ses propres textes fixes, jamais un corps brut.

| Réponse | Effet |
|---|---|
| 401 sans jeton envoyé (connexion) | « Identifiants incorrects », mot de passe vidé |
| 401 avec jeton envoyé | Session effacée, connexion avec « session expirée » ; ignoré si le jeton n'est plus celui de la session en cours |
| 403 (suppression du compte) | « Mot de passe incorrect » près du champ, session gardée |
| 404 | « Tâche introuvable », liste relue |
| 422 | Chaque violation près de son champ, selon `propertyPath` |
| 429 | « Trop de tentatives », délai lu dans `Retry-After` |
| `fetch` échoue | « Service injoignable, réessayez », saisie et session gardées, aucun renvoi automatique |
| 500 ou réponse imprévue | Message générique ; pour le compte, invitation à vérifier en se reconnectant |

**Quatre cas où l'API ne suffit pas**, réglés dans l'interface
- *Connexion avec un champ vide* : l'API ne renvoie pas de `violations`. L'interface contrôle les deux champs et reprend les textes de `RegisterInput.php`. Un e-mail mal formé donne « identifiants incorrects ».
- *Date incomplète* : `<input type="date">` rend une valeur vide, qui effacerait l'échéance en silence. L'interface lit `validity.badInput`, affiche le texte de `TaskInput.php` et n'envoie rien (CA67).
- *Filtre sans résultat* : un second appel sans filtre distingue CA62 de CA63.
- *Page trop grande* : `items` vide et `total` positif mènent à la page `ceil(total / perPage)` (CA64).

**Accessibilité** : `<dialog>` natif avec `showModal()` pour les confirmations (focus et Échap fournis), étiquettes visibles, `aria-describedby` et `role="alert"` pour les erreurs.

**Tests**

| Moyen | Critères |
|---|---|
| Playwright, API simulée (`page.route`) sur la vraie page Symfony, sans base | CA50 à CA82 ; CA83 (étiquettes, liens erreur-champ) ; CA84 (clavier, focus, Échap) ; CA85 (pas de défilement horizontal à 360 px) ; aucune violation CSP |
| Playwright, un parcours avec la vraie API sur `pilote_test` | Inscription, connexion, tâches, suppression du compte : vérifie que la simulation suit le contrat |
| PHPUnit | Routes de la page, en-têtes, 404 hors liste |
| À la main | CA58 (fermeture du navigateur, onglet dupliqué ou rouvert), CA83 avec un lecteur d'écran, CA84 et CA85 à l'œil (focus visible, zones à toucher), Firefox et Safari |

Le parcours réel doit tourner en environnement `test`. Or `php -S` peut ignorer la variable `APP_ENV` selon `variables_order` et utiliser alors la base de développement. Playwright lance donc `php -d variables_order=EGPCS -S 127.0.0.1:8001 -t public` avec `APP_ENV=test`, et refuse de continuer si `/_error/500`, route propre au développement, ne répond pas 404 (essai 4).

## 4. Alternatives écartées

- **JavaScript sans framework** : zéro paquet, mais rendu, échappement et états à écrire et relire à la main ; à reprendre si la cliente refuse Node dans l'installation.
- **Twig** : un paquet Composer, une session par cookie et une protection CSRF en plus ; le cookie est partagé entre onglets (contraire à CA58) et l'API ne serait plus utilisée.
- **Cookie `HttpOnly`** : illisible par un script, mais partagé entre onglets, avec CSRF et API à modifier.
- **`localStorage`** : survit à la fermeture. **Mémoire seule** : perdue au rechargement. Les deux contredisent CA58.
- **Jeton écrit au seul moment de quitter la page** : réduirait la copie par duplication, mais fragile sur téléphone et sans effet sur la restauration.
- **Serveur de développement Vite et `@vitejs/plugin-react`** : rechargement à chaud, contre un second processus, un proxy et une CSP différente.
- **Vitest, jsdom et Testing Library** : trois paquets qui ne vérifient ni CSP, ni bouton « précédent », ni affichage à 360 px.
- **Build versionné** : pas de Node à installer, mais différences illisibles et risque d'écart avec les sources.

## 5. Conséquences

- **Avantages** : une adresse, un serveur, pas de CORS, API intacte, deux paquets livrés au navigateur.
- **Onglet dupliqué ou restauré** : certains navigateurs copient `sessionStorage` quand on duplique un onglet, rouvre un onglet fermé ou restaure la session. CA58 n'est alors pas tenu, dans la limite d'une heure. Sur un appareil partagé, il faut se déconnecter. **À accepter par la cliente.**
- **Déconnexion sans réseau** : l'appareil oublie le jeton, mais le serveur l'accepte jusqu'à son expiration. **À accepter par la cliente.**
- **Coupure pendant une création** : la tâche a pu être enregistrée ; réessayer peut la créer deux fois. L'API n'a rien pour l'éviter.
- **Autre serveur plus tard** : reposer les en-têtes, y compris sur `/build/`, ajouter HTTPS, et renvoyer les adresses inconnues vers `index.php`. Les noms fixes demanderont une règle de cache.
- **Maintenance** : `npm audit` s'ajoute à `composer audit`. `php -S` reste un serveur local.

**À vérifier par un essai.** Les essais 1 (avec des fichiers fictifs), 2, 3 et 4 ont été faits le 2026-12-17 ; les autres demandent l'interface.

| N° | Affirmation | Commande | Résultat attendu |
|---|---|---|---|
| 1 | `php -S` sert page et fichiers | `curl.exe -i` sur `/taches/12`, `/build/app.js`, `/build/absent.js` | 200 HTML avec CSP ; 200 avec un type JavaScript ; 404. **Confirmé**, sauf la CSP, à contrôler avec le vrai contrôleur |
| 2 | Vite 8 compile le JSX sans plugin, TypeScript 7 accepte les types React | `npm run build` | Succès ; `public/build/` ne contient que `app.js` et `app.css`. **Confirmé**, avec `types: ["vite/client"]` pour l'import du CSS |
| 3 | Playwright utilise Chrome installé | `npx playwright test`, sans `playwright install` | Les tests démarrent, rien n'est téléchargé. **Confirmé** (Chrome 158) |
| 4 | Le serveur de test est bien en `test` | Serveur lancé comme ci-dessus, puis `curl.exe -i http://127.0.0.1:8001/_error/500` | 404 (500 en développement) ; **avant tout parcours réel**. **Confirmé** : 404 avec `variables_order=EGPCS`, 500 sans, malgré `APP_ENV=test` |
| 5 | React respecte la CSP | Ouvrir chaque écran, console ouverte | Aucune violation |
| 6 | Onglet dupliqué, rouvert, session restaurée | À la main dans Chrome, Edge et Firefox | Noter où la session est copiée |
| 7 | « Précédent » après déconnexion, aussi en revenant d'un autre site | À la main, puis Playwright | Connexion affichée, aucune tâche visible |
| 8 | Le `package-lock.json` créé sous Windows marche sous Linux | `npm ci --ignore-scripts` puis `npm run build` en CI | Succès |

## 6. Tâches

À faire dans cet ordre, un agent à la fois, après l'accord de la cliente.

| N° | Rôle | Fichiers | Critère de fin |
|---|---|---|---|
| 1 | backend-developer | `src/Controller/WebAppController.php`, `tests/Functional/WebAppTest.php` | Routes de la liste en 200 avec les quatre en-têtes, `/hors-api` en 404 ; `php bin/phpunit` et `lint:container` au vert |
| 2 | frontend-developer | `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `assets/{api,session,router,types}.ts` | Essai 2 réussi avec une entrée provisoire non gardée ; `npx tsc --noEmit` sans erreur ni `any` |
| 3 | frontend-developer | `assets/components/*`, `assets/styles.css`, `assets/pages/{Home,Login,Register,Account}.tsx` | CA50 à CA53, CA73 à CA76 écrits ; types au vert |
| 4 | frontend-developer | `assets/pages/{TaskList,TaskForm}.tsx` | CA59 à CA72 écrits ; types au vert |
| 5 | frontend-developer | `assets/App.tsx`, `assets/main.tsx` | `npm run build` au vert ; essais 1 et 5 réussis ; tous les écrans ouverts dans un navigateur |
| 6 | qa-engineer | `playwright.config.ts`, `tests/web/*` | Essais 3, 4 et 7 réussis ; tableau CA vers test rendu ; liste des contrôles à la main remise, dont l'essai 6 |
| 7 | devops-engineer | `.github/workflows/{ci,securite}.yml` | Job toujours nommé `tests`, avec Node 26.13.0 (action fixée par empreinte), `npm ci --ignore-scripts`, build, PHPUnit puis Playwright ; `npm audit` ajouté ; essai 8 réussi |
| 8 | documentation-agent | `README.md`, `CHANGELOG.md` | Node, build, `npm run dev`, tests web et limites de la section 5 décrits ; « Aucun outil en plus » corrigé |

Après la tâche 5 : relecture par code-reviewer et security-engineer, sans écriture. Un défaut trouvé ensuite revient à l'auteur du fichier. Les tests web et PHPUnit ne tournent pas en même temps : PHPUnit recrée le schéma de `pilote_test`. Le parcours réel vide d'abord `cache.rate_limiter` en `test` (5 inscriptions par heure).
