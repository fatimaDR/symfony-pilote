# 007 - Séparation du frontend et du backend

Statut : validée par la cliente le 2026-12-18, avec toutes les recommandations de la section 5 (question 4 : écran « Page introuvable »).

La numérotation continue après la spécification 006 (dernière story S29, dernier critère CA184).

## 1. Contexte

Aujourd'hui, Symfony sert à la fois l'API et la page de l'interface web (spec 004), à la même adresse. La cliente veut deux applications distinctes, chacune avec ses dépendances, son build, ses tests et son README, qui communiquent seulement par l'API. Aucun écran et aucune route d'API ne change de comportement pour l'utilisateur. L'application n'est pas hébergée et ne le sera pas pour le moment : rien n'est demandé sur la production.

Choix déjà faits par la cliente :

- un seul dépôt, deux dossiers : `backend/` (Symfony, API, migrations, tests PHPUnit) et `frontend/` (React, TypeScript, Vite, tests Playwright) ;
- en local, deux serveurs : le frontend sur `http://127.0.0.1:5173` (Vite) et l'API sur `http://127.0.0.1:8000` ;
- l'API n'autorise par CORS que l'origine du frontend, configurable, avec le paquet `nelmio/cors-bundle`.

## 2. Stories

- **S30** - En tant que développeur, je veux lancer le backend et le frontend comme deux applications indépendantes, chacune dans son dossier, afin de les faire évoluer, les construire et les tester séparément.
- **S31** - En tant que développeur, je veux que le frontend appelle l'API à une adresse configurable afin de ne pas figer l'adresse dans le code.
- **S32** - En tant que développeur, je veux que l'API accepte les appels du navigateur venant du seul frontend autorisé, et de nul autre, afin que l'interface fonctionne sans ouvrir l'API à n'importe quel site.
- **S33** - En tant qu'utilisateur, je veux que la page de l'interface garde les mêmes protections (CSP et autres en-têtes) alors qu'elle n'est plus servie par Symfony afin que ma session reste protégée.
- **S34** - En tant que développeur, je veux que Symfony ne serve plus de page HTML afin que le backend soit une API seule.
- **S35** - En tant que développeur, je veux des tests et une intégration continue par application, avec toujours un parcours réel de bout en bout, afin de détecter toute régression.
- **S36** - En tant que cliente, je veux que tout ce qui est décrit dans les specs 004 à 006 fonctionne comme avant, et que l'historique du code soit conservé afin de ne rien perdre.
- **S37** - En tant que nouveau développeur, je veux un README racine court et un README par application afin de démarrer sans aide.

## 3. Critères d'acceptation

Hypothèses retenues (voir section 5) : l'adresse de l'API est une variable de configuration du frontend ; l'origine autorisée est une variable de configuration du backend ; les routes HTML ne sont plus servies par Symfony ; les règles de validation, codes et messages de l'API restent ceux du README actuel.

**Deux applications (S30)**
- CA185. Étant donné un clone du dépôt, quand on liste la racine, alors le code PHP (`src`, `config`, `migrations`, `bin`, `public/index.php`, `composer.json`, tests PHPUnit) est dans `backend/`, et le code de l'interface (sources React, `package.json`, configuration Vite et TypeScript, tests Playwright) est dans `frontend/`. Aucun `composer.json` n'est dans `frontend/` et aucun `package.json` dans `backend/`.
- CA186. Étant donné `backend/` installé et la base migrée, quand on lance le serveur de l'API sur `127.0.0.1:8000`, alors `/api/...` répond comme avant, sans que le frontend soit lancé ni compilé.
- CA187. Étant donné `frontend/` installé, quand on lance son serveur de développement sur `127.0.0.1:5173` alors que l'API est arrêtée, alors la page s'affiche et une action qui appelle l'API donne « service injoignable, réessayez » (CA78), sans page blanche.
- CA188. Étant donné `npm run build` dans `frontend/`, quand il se termine, alors le résultat est dans un dossier de `frontend/` non versionné, et `backend/public/` ne contient que `index.php`.

**Adresse de l'API configurable (S31)**
- CA189. Étant donné aucun réglage, quand le frontend appelle l'API, alors il utilise `http://127.0.0.1:8000`. Un fichier d'exemple versionné montre le réglage ; le fichier local ne l'est pas.
- CA190. Étant donné une autre adresse configurée, quand l'utilisateur utilise tous les écrans, alors tous les appels vont à cette adresse, y compris la déconnexion et l'export, et aucun appel d'API n'est envoyé au serveur du frontend.
- CA191. Étant donné une adresse vide ou qui n'est pas une adresse `http` ou `https` valide, quand on compile ou lance le frontend, alors l'opération échoue avec un message qui dit quel réglage corriger.
- CA192. Étant donné l'interface, quand elle rencontre 401, 403, 404, 422, 429, une coupure réseau ou 500, alors les messages et réactions sont ceux des CA55, CA75, CA71, CA53, CA79 (délai tiré de `Retry-After`), CA78 et CA80. Le jeton ne figure jamais dans une adresse ni dans l'adresse de l'API.

**CORS (S32)**
- CA193. Étant donné l'origine du frontend autorisée dans la configuration du backend (valeur par défaut `http://127.0.0.1:5173`), quand une requête de cette origine arrive, alors la réponse contient `Access-Control-Allow-Origin` égal à cette origine exacte (jamais `*`) et `Vary: Origin`.
- CA194. Étant donné un préflight `OPTIONS` sur une route `/api` depuis l'origine autorisée, demandant les en-têtes `authorization` et `content-type` et les méthodes GET, POST, PATCH ou DELETE, quand il arrive, alors la réponse est un succès sans corps qui autorise ces méthodes et ces deux en-têtes, avec une durée de cache `Access-Control-Max-Age`. Le préflight n'exige pas de jeton, n'écrit rien en base et ne compte dans aucune limite de débit (inscription, connexion, suppression de compte, export).
- CA195. Étant donné une origine non autorisée (autre port, `localhost` au lieu de `127.0.0.1`, origine `null`), quand elle envoie un préflight ou une requête, alors la réponse ne contient aucun en-tête `Access-Control-Allow-*`. Les règles d'accès ne changent pas : sans jeton valide, la réponse reste `401` (CA164).
- CA196. Étant donné l'origine autorisée, quand l'API répond 401, 404, 409, 422, 429 ou 500, alors ces réponses contiennent aussi les en-têtes CORS, sinon le navigateur les masquerait et l'interface afficherait à tort « service injoignable ».
- CA197. Étant donné une réponse `429`, quand le frontend l'appelle depuis son origine, alors il peut lire `Retry-After` (`Access-Control-Expose-Headers`), et affiche le délai (CA79).
- CA198. Étant donné la configuration CORS, quand on la lit, alors elle n'autorise pas les identifiants (pas de cookie, pas de `Access-Control-Allow-Credentials`) et n'autorise que ces méthodes et en-têtes.
- CA199. Étant donné une origine non configurée, ou une valeur `*` ou mal formée, quand le backend démarre ou traite une requête, alors aucune origine n'est autorisée (fermé par défaut) et `*` est refusé ; rien n'est autorisé par oubli.
- CA200. Étant donné un utilisateur connecté, quand il télécharge l'export de ses données depuis l'interface, alors il obtient le même fichier `mes-donnees.json` qu'avant, avec les mêmes en-têtes côté API (spec 005).

**En-têtes de sécurité de la page (S33)**
- CA201. Étant donné la page du frontend servie par le serveur de développement et par l'aperçu du build, quand on la demande, alors la réponse porte `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` et `Cache-Control: no-store`. La politique reste celle de l'ADR 004 (`default-src 'none'`, `script-src 'self'`, `style-src 'self'`, `img-src 'self'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`), avec un `connect-src` modifié selon CA202.
- CA202. Étant donné l'adresse de l'API configurée, quand on lit `connect-src`, alors il contient `'self'` et exactement l'origine de l'API, sans joker ni schéma entier (`https:`, `*`). Changer l'adresse de l'API change `connect-src` en conséquence.
- CA203. Étant donné l'aperçu du build, quand un test parcourt tous les écrans en appelant l'API depuis une autre origine, alors aucune violation de CSP n'est signalée.
- CA204. Étant donné le serveur de développement, quand son fonctionnement impose un assouplissement de la politique (rechargement à chaud), alors cet assouplissement est limité au développement, absent de l'aperçu du build et listé dans le README du frontend (question 3).
- CA205. Étant donné un en-tête manquant ou un `connect-src` sans l'API, quand le test des en-têtes tourne, alors il échoue.

**Routes HTML (S34)**
- CA206. Étant donné le backend, quand on demande en GET `/`, `/connexion`, `/inscription`, `/taches`, `/taches/nouvelle`, `/taches/12`, `/compte`, `/etiquettes` ou `/donnees-personnelles`, alors la réponse est `404` (plus de page HTML). `WebAppController` et ses tests sont retirés du backend, et `/hors-api` reste en `404` (`ApiErrorTest`).
- CA207. Étant donné le frontend en développement et en aperçu du build, quand on ouvre directement ou recharge l'une des adresses du CA206, alors l'écran correspondant s'affiche (connexion si l'écran est réservé, CA54), avec les en-têtes du CA201.
- CA208. Étant donné une adresse inconnue du frontend, quand on l'ouvre, alors le comportement est celui décidé à la question 4.

**Tests et intégration continue (S35)**
- CA209. Étant donné `backend/`, quand on lance `php bin/phpunit`, alors les tests de l'API passent sur la base `pilote_test`, comme avant, et les tests de la page HTML n'existent plus.
- CA210. Étant donné `frontend/`, quand on lance les tests Playwright, alors Playwright démarre lui-même le frontend (aperçu du build) et, pour le parcours réel, l'API en environnement `test` avec les garde-fous de l'ADR 004 (essai 4 : `/_error/500` doit répondre 404, sinon arrêt) et l'origine du frontend de test autorisée par CORS.
- CA211. Étant donné le parcours réel (inscription, connexion, création d'une tâche avec étiquette, suppression du compte), quand il tourne, alors les appels sont de vrais appels entre deux origines, ce qui prouve le CORS. Les autres tests gardent l'API simulée (`page.route`) et n'ont besoin ni de base ni d'API.
- CA212. Étant donné les tests PHPUnit, quand ils tournent, alors ils couvrent CA193 à CA199 (origine autorisée, refusée, préflight sans limite de débit ni base, réponses d'erreur, configuration vide).
- CA213. Étant donné la CI, quand elle tourne, alors le contrôle nommé `tests` existe toujours et fait, dans l'ordre : installation et vérifications du backend, PHPUnit, validation du schéma, puis installation du frontend, types, build, Playwright. PHPUnit et le parcours réel ne tournent jamais en même temps (`pilote_test`).
- CA214. Étant donné la CI, quand elle tourne, alors `composer audit` (backend), `npm audit` (frontend) et la recherche de secrets sur tout le dépôt sont toujours exécutés, avec les mêmes seuils d'échec qu'avant, et les caches se fondent sur les bons fichiers de verrouillage.
- CA215. Étant donné la CI, quand on lit ses fichiers, alors aucun secret n'est ajouté : les valeurs publiques de test restent marquées comme telles, et les fichiers de configuration locaux (`.env.local`, réglage de l'API du frontend) ne sont pas versionnés.

**Non-régression et historique (S36)**
- CA216. Étant donné les critères CA50 à CA85 (spec 004), CA86 à CA130 (005) et CA131 à CA184 (006), quand les tests des deux applications tournent, alors tous passent. Les tests existants sont déplacés, non supprimés, sauf ceux de la page HTML (CA206). Un tableau liste chaque test retiré et la raison. Les cas « non connecté », « données invalides », « accès à l'objet d'autrui » et « liste vide » restent couverts.
- CA217. Étant donné les routes `/api`, quand on compare avant et après, alors les chemins, codes, corps, messages et en-têtes sont identiques, aux seuls en-têtes CORS près (CA193 à CA198). Aucune migration, aucune modification du schéma.
- CA218. Étant donné la session, quand l'utilisateur recharge la page, ouvre un nouvel onglet ou dépasse une heure, alors le comportement est celui du CA58 et du CA55. Le jeton reste en `sessionStorage`, jamais dans un cookie. Le changement d'adresse du site oblige à se reconnecter une fois (question 8).
- CA219. Étant donné le dépôt, quand on retrace `git log --follow` d'un fichier de chaque application (par exemple `assets/api.ts` et un contrôleur de l'API), alors l'historique d'avant la séparation apparaît : les fichiers ont été déplacés (`git mv`) sans réécriture.
- CA220. Étant donné la nouvelle structure, quand on cherche cookie ou ressource tierce, alors il n'y en a pas (CA118, CA184).

**Documentation (S37)**
- CA221. Étant donné le README racine, quand on le lit, alors il fait une page au plus : objet du projet, structure en deux dossiers, démarrage rapide des deux serveurs, liens vers les deux README, les specs et les ADR. Il ne répète ni les routes ni les règles de l'API.
- CA222. Étant donné `backend/README.md`, quand on le lit, alors il couvre : prérequis, installation, `preparer-env.php`, base et migrations, lancement sur `:8000`, variable de l'origine CORS, routes et erreurs, limites connues de l'API, données personnelles, tests PHPUnit.
- CA223. Étant donné `frontend/README.md`, quand on le lit, alors il couvre : prérequis Node, installation, réglage de l'adresse de l'API, développement sur `:5173`, build, aperçu, en-têtes de sécurité et leur limite en développement, écrans, tests Playwright (simulés et parcours réel, qui demande le backend), limites de l'interface.
- CA224. Étant donné un clone propre, quand une personne suit les README dans l'ordre, alors les deux serveurs démarrent et le parcours « inscription, connexion, tâche » marche dans le navigateur. Tous les liens des README vers `docs/` sont valides et les anciens chemins (`public/build`, `assets/`) ont disparu.

## 4. Hors périmètre

- Hébergement, production, HTTPS, nom de domaine, proxy, CDN, cache de production, planification de `app:purge-expired` : le lot 2 de la spécification 005 reste tel quel.
- Tout changement fonctionnel : écran, route d'API, règle de validation, limite de débit, durée du jeton, authentification (cookies, renouvellement du jeton).
- Rendu côté serveur, application mobile, plusieurs frontends.
- Outils de monorepo (espaces de travail npm, `package.json` racine), conteneurisation des deux applications.
- Choix techniques détaillés (noms de variables, ports de test, outil de génération des en-têtes) : ADR 007 à écrire à la réalisation ; il remplacera les parties de l'ADR 004 sur « Qui sert quoi », les en-têtes et le développement.
- Traduction ou refonte du frontend.

## 5. Questions ouvertes

1. **Réglage de l'adresse de l'API.** Hypothèse : variable lue à la compilation, avec défaut `http://127.0.0.1:8000` (CA189). Autre choix : fichier de configuration lu à l'exécution, utile seulement si on déploie un même build sur plusieurs adresses. Recommandation : variable de compilation ; sans hébergement, l'autre choix n'apporte rien.
2. **Réglage de l'origine CORS.** Hypothèse : une seule origine exacte, variable d'environnement du backend, défaut `http://127.0.0.1:5173`. `localhost` et `127.0.0.1` sont deux origines différentes : ouvrir le frontend sur `localhost:5173` sera refusé. Recommandation : une origine, documentée dans le README ; élargir à une liste seulement si un besoin réel apparaît.
3. **Politique CSP en développement.** Le serveur de développement de Vite injecte un script en ligne et une connexion WebSocket pour le rechargement à chaud, ce qu'une CSP stricte bloque. L'ADR 004 avait écarté cette voie pour ne pas affaiblir la CSP. Recommandation : la CSP stricte s'applique à l'aperçu du build et aux tests Playwright (qui font foi) ; en développement, seul l'assouplissement minimal est permis, limité à `127.0.0.1:5173` et listé (CA204). Si la cliente refuse tout assouplissement : développer avec `vite build --watch` et l'aperçu, sans rechargement à chaud.
4. **Adresse inconnue.** Avant, Symfony répondait un vrai `404` HTTP. Un serveur de frontend renvoie la page pour toute adresse (sinon `/taches/12` rechargée échouerait). Recommandation : un petit écran « page introuvable » en français avec un lien vers l'accueil, sans statut HTTP 404. C'est le seul changement visible, accepté comme conséquence de la séparation ; à confirmer par la cliente.
5. **En-têtes de réponse exposés au frontend.** `Retry-After` est indispensable (CA197). `Content-Disposition` et `Location` ne servent que si le frontend les lit. Vérifié : le frontend nomme lui-même le fichier exporté (`link.download`, `assets/api.ts`) et ne lit ni `Content-Disposition` ni `Location`. Recommandation : n'exposer que `Retry-After`.
6. **Fichiers à la racine.** Recommandation : `docs/`, `.github/`, `CHANGELOG.md` et le README court restent à la racine ; `compose.yaml` (base MySQL, seul le backend l'utilise) va dans `backend/`, et la CI est adaptée (CA213).
7. **Dossier de build du frontend.** Hypothèse : `frontend/dist/` (valeur par défaut de Vite), non versionné, à la place de `public/build/`. Recommandation : `dist/`.
8. **Session à la bascule.** Le `sessionStorage` est propre à l'origine : après la séparation, le site est à `:5173` et non plus `:8000`, donc les sessions ouvertes sont perdues une fois. Recommandation : accepter, aucune donnée n'est touchée (CA218).
9. **Ports de test.** Recommandation : Playwright lance l'aperçu du build sur un port dédié (4173 par défaut) et l'API de test sur 8001, avec l'origine du frontend de test passée à l'API par variable d'environnement ; ports définitifs fixés dans l'ADR 007.
10. **Dépendance du frontend à l'API pour les tests.** Le parcours réel de `frontend/` exige PHP, MySQL et le backend installé. Recommandation : l'accepter et le dire dans le README ; les tests simulés restent utilisables sans backend.
11. **ADR.** Recommandation : écrire l'ADR 007 (choix des paquets, ports, configuration, CSP) avant les développements, et marquer dans l'ADR 004 les passages remplacés.
