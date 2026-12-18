# symfony-pilote : frontend (interface web)

Interface web de l'application de gestion des tâches. C'est une application à part, en React, TypeScript et Vite. Elle parle à l'API du dossier [../backend/](../backend/) seulement par HTTP. Elle a son propre serveur et son propre build. Vue d'ensemble du dépôt : [../README.md](../README.md).

Documents liés :

- interface web : [spécification 004](../docs/specs/004-interface-web.md) et [ADR 004](../docs/adr/004-interface-web.md) ;
- séparation du frontend et du backend : [spécification 007](../docs/specs/007-separation-front-back.md) et [ADR 007](../docs/adr/007-separation-front-back.md) ;
- API et configuration du backend : [../backend/README.md](../backend/README.md).

## Prérequis

- Node 26 ou plus récent (champ `engines` de `package.json`). La CI utilise la version 26.13.0. npm est fourni avec Node.
- Pour `npm run test:web` et `npm run test:web:simule` : Google Chrome installé sur le poste. Playwright l'utilise, et aucun navigateur n'est téléchargé.
- Pour `npm run test:web` seulement : PHP dans le PATH, MySQL lancé et le backend installé (voir [../backend/README.md](../backend/README.md)), et la base `pilote_test` avec son schéma : lancez une fois `php bin/phpunit` dans `backend/`, qui la reconstruit à partir des migrations. `npm run test:web:simule` n'a besoin ni de PHP, ni de base, ni de backend.

## Installation

Toutes les commandes se lancent depuis le dossier `frontend/`.

```
cd frontend
npm ci --ignore-scripts
```

`npm ci` installe les versions fixées dans `package-lock.json`. `--ignore-scripts` n'exécute aucun script d'installation des paquets. La CI fait de même.

## Adresse de l'API

Par défaut, l'interface appelle l'API sur `http://127.0.0.1:8000`. Pour une autre adresse :

1. copiez `frontend/.env.example` vers `frontend/.env.local`. Ce fichier local n'est jamais versionné ;
2. changez la valeur de `VITE_API_URL` dans `.env.local` :

```
VITE_API_URL=http://127.0.0.1:8000
```

Règles :

- la valeur est une origine exacte : `http://` ou `https://`, un hôte, un port facultatif. Pas de chemin, pas de barre finale, pas de requête, pas de fragment, pas d'identifiants ;
- une valeur vide ou invalide arrête `npm run dev`, `npm run build` et `npm run preview`. Le message dit quel réglage corriger (`VITE_API_URL`) ;
- une variable déjà définie dans l'environnement du terminal l'emporte sur le fichier ;
- le fichier est lu dans le dossier courant : lancez les commandes depuis `frontend/` ;
- la valeur est figée à la compilation : après un changement, relancez `npm run dev` ou refaites le build ;
- l'API doit autoriser l'origine de l'interface (CORS). Voir la section « CORS » de [../backend/README.md](../backend/README.md).

## Développement

```
npm run dev
```

Le serveur de développement écoute sur `http://127.0.0.1:5173`. Le port est fixe : si le port est pris, le lancement échoue. Ne lancez pas `npm run preview` en même temps, il utilise le même port.

## Build

```
npm run build
```

Cette commande vérifie les types (`tsc --noEmit`), puis compile l'interface dans `frontend/dist/`. Ce dossier n'est pas versionné. Il n'est plus écrit dans `backend/public/`, qui ne contient que `index.php`.

## Aperçu

Après un build :

```
npm run preview
```

L'aperçu sert `dist/` sur `http://127.0.0.1:5173`, avec les en-têtes de sécurité de la politique stricte. Ce n'est pas un serveur de production.

## En-têtes de sécurité

Les serveurs Vite (développement et aperçu) posent ces en-têtes sur leurs réponses. Ils viennent de `config/security.ts`.

| En-tête | Valeur |
|---|---|
| `Content-Security-Policy` | voir ci-dessous |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `Cache-Control` | `no-store` |

Politique stricte (aperçu et tests Playwright, qui font foi) :

- `default-src 'none'`
- `script-src 'self'`
- `style-src 'self'`
- `connect-src 'self'` plus l'origine de l'API configurée (par exemple `http://127.0.0.1:8000`)
- `img-src 'self'`
- `base-uri 'none'`
- `form-action 'none'`
- `frame-ancestors 'none'`

En développement (`npm run dev`), la seule différence est `style-src 'self' 'unsafe-inline'`, parce que Vite injecte du CSS dans la page. `script-src` reste `'self'` : il n'y a pas de script en ligne, et aucun `ws:` ni joker n'est ajouté. Cet assouplissement n'existe ni dans l'aperçu ni dans les tests.

## Écrans

| Adresse | Écran | Accès |
|---|---|---|
| `/` | Accueil | Public |
| `/inscription` | Inscription | Visiteur seulement |
| `/connexion` | Connexion | Visiteur seulement |
| `/taches` | Liste des tâches, avec filtre par statut, filtre par étiquettes et pages | Connexion |
| `/taches/nouvelle` | Création d'une tâche | Connexion |
| `/taches/{id}` | Modification d'une tâche, avec le choix de ses étiquettes | Connexion |
| `/compte` | Compte, avec téléchargement de ses données et suppression du compte | Connexion |
| `/etiquettes` | Étiquettes : liste avec nombre de tâches, création, renommage, suppression | Connexion |
| `/donnees-personnelles` | Données personnelles : texte fixe | Public |

Une adresse réservée sans connexion ouvre l'écran de connexion. L'adresse demandée est gardée en mémoire, jamais dans l'URL.

Une adresse inconnue affiche l'écran « Page introuvable », avec un lien vers l'accueil. Voir « Limites » plus bas.

La connexion reste active quand on recharge la page dans le même onglet, pendant une heure au plus. Dans un nouvel onglet, ou après avoir fermé le navigateur, il faut se reconnecter. Le jeton est gardé dans `sessionStorage`, jamais dans un cookie ni dans une adresse.

**Après la séparation** : l'interface est maintenant à `http://127.0.0.1:5173`, au lieu de `http://127.0.0.1:8000`. Le `sessionStorage` est propre à chaque adresse. Une session ouverte sur l'ancienne adresse n'est donc pas reprise : il faut se reconnecter une fois.

Navigateurs visés : les deux dernières versions de Chrome, Edge, Firefox et Safari. Seul Chrome est testé automatiquement (voir Tests).

## Tests

Les tests Playwright sont dans `tests/web/`. Trois fichiers de configuration :

- `playwright.config.ts` : configuration complète (API de test et frontend) ;
- `playwright.simule.config.ts` : configuration sans API ;
- `playwright.commun.config.ts` : réglages communs, avec les ports de test (API `8001`, aperçu `4173`).

### Tests simulés

```
npm run test:web:simule
```

L'API est simulée (`page.route`). Playwright lance seulement le frontend : un build de test dans `dist-test/`, puis son aperçu sur `http://127.0.0.1:4173`. Il n'y a ni PHP, ni base, ni API. Le parcours réel est exclu.

### Tests complets, avec l'API réelle

```
npm run test:web
```

La commande vérifie d'abord les types des tests, puis lance deux serveurs :

- l'API de test : `php -d variables_order=EGPCS -S 127.0.0.1:8001 -t public`, dans le dossier `../backend`, avec `APP_ENV=test` et `CORS_ALLOW_ORIGIN=http://127.0.0.1:4173` ;
- l'aperçu du frontend sur `http://127.0.0.1:4173`, construit avec `VITE_API_URL=http://127.0.0.1:8001`.

Avant les tests, un contrôle vérifie que `/_error/500` répond `404` sur l'API. Cette route n'existe qu'en développement. Si ce n'est pas le cas, les tests s'arrêtent pour ne pas toucher la base de développement.

Le parcours réel (`parcours-reel.spec.ts`) crée un compte, des tâches et des étiquettes, se déconnecte, se reconnecte, exporte les données et supprime le compte. Il passe par de vrais appels entre deux origines. Il utilise la base `pilote_test`. Il faut donc PHP, MySQL lancé et le backend installé.

- Ne lancez pas `npm run test:web` en même temps que `php bin/phpunit` : les deux utilisent `pilote_test`.
- Le build de test est refait à chaque lancement. Il n'est pas nécessaire de faire `npm run build` avant.

### Autres tests

- `tests/web/configuration.spec.ts` : adresse de l'API (valeurs acceptées et refusées), en-têtes de sécurité, et build de test.
- `tests/web/donnees-personnelles.spec.ts` : compare la page au registre `../docs/registre-traitements.md`.
- `tests/web/securite.spec.ts` : en-têtes de l'aperçu sur les adresses de l'interface.

## Limites de l'interface

Limites acceptées par la cliente (ADR 004, section 5) :

- Onglet dupliqué ou rouvert : certains navigateurs copient la session dans le nouvel onglet ou la restaurent. Elle reste valable jusqu'à une heure. Sur un appareil partagé, déconnectez-vous.
- Déconnexion sans réseau : l'appareil oublie le jeton, mais le serveur l'accepte jusqu'à son expiration.
- Coupure pendant une création : la tâche a pu être enregistrée. Réessayer peut la créer une seconde fois, l'API ne l'empêche pas.

Autres points :

- Les en-têtes de sécurité ne sont posés que par les serveurs Vite (développement et aperçu). Un futur hébergement devra les reprendre : la politique stricte est `securityHeaders(origine, 'strict')` dans `config/security.ts`.
- L'adresse de l'API accepte `http:`. Un futur hébergement devra utiliser `https:`.
- Il n'y a pas de `Permissions-Policy`.
- En développement, la politique est assouplie par `style-src 'unsafe-inline'` (voir « En-têtes de sécurité »).
- Une adresse inconnue affiche « Page introuvable » avec un statut `200`, et non un statut HTTP `404`. C'est le seul changement visible de la séparation, accepté par la cliente (ADR 007, section 5).
- `npm run preview` n'est pas un serveur de production.
- Ces contrôles ne sont pas automatisés, et ne sont pas tous faits : lecteur d'écran, Firefox, Safari, téléphone réel.
- Une reconnexion est nécessaire une fois après la bascule vers `127.0.0.1:5173` (voir « Écrans »).
