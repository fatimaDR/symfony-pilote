# symfony-pilote

API de gestion des tâches personnelles, où chaque utilisateur organise son travail. Chaque utilisateur a un compte et ne voit que ses propres tâches.

Il y a désormais une interface web en plus de l'API. Elle est servie à la même adresse, par le même serveur.

Les spécifications et la décision d'architecture sont dans `docs/specs/001-gestion-taches.md` et `docs/adr/001-api-gestion-taches.md`.

La déconnexion et la limitation des inscriptions sont décrites dans la [spécification 002](docs/specs/002-deconnexion-limite-inscriptions.md) et dans l'[ADR 002](docs/adr/002-deconnexion-limite-inscriptions.md).

La suppression de compte est décrite dans la [spécification 003](docs/specs/003-suppression-compte.md) et dans l'[ADR 003](docs/adr/003-suppression-compte.md).

L'interface web est décrite dans la [spécification 004](docs/specs/004-interface-web.md) et dans l'[ADR 004](docs/adr/004-interface-web.md).

## Prérequis

- PHP 8.4 avec les extensions `intl`, `mbstring`, `pdo_mysql` et `zip`
- Composer 2
- Node 26 et npm (le champ `engines` de `package.json` demande Node 26 ou plus récent)
- Docker Desktop

## Installation

```
composer install
php bin/preparer-env.php
docker compose up -d --wait
php bin/console doctrine:migrations:migrate --no-interaction
```

`preparer-env.php` crée les fichiers de configuration locaux (`.env.docker.local`, `.env.local`, `.env.test.local`) avec des mots de passe aléatoires. Ils ne sont jamais versionnés. Le script refuse de modifier les fichiers qui existent déjà.

MySQL écoute sur `127.0.0.1:3307`. L'utilisateur de développement n'a pas le droit `DROP`.

Interface web : installez les paquets npm, puis compilez l'interface.

```
npm ci --ignore-scripts
npm run build
```

`npm ci` installe les versions fixées dans `package-lock.json` et n'exécute pas les scripts d'installation des paquets. `npm run build` vérifie les types puis compile l'interface dans `public/build/`, dossier non versionné.

## Lancement local

Le serveur PHP intégré suffit à lancer l'API et l'interface, une fois `npm run build` fait (voir Installation).

```
php -S 127.0.0.1:8000 -t public
```

L'API répond alors sur `http://127.0.0.1:8000/api/...`. L'interface web est sur `http://127.0.0.1:8000/`. La base doit être lancée et migrée (voir Installation).

Pour modifier l'interface, lancez `npm run dev` dans un autre terminal. Il recompile `public/build/` à chaque modification. La page ne se recharge pas seule : rechargez-la à la main.

## Interface web

Les écrans sont servis par le même serveur que l'API, à ces adresses :

| Adresse | Écran |
|---|---|
| `/` | Accueil |
| `/inscription` | Inscription |
| `/connexion` | Connexion |
| `/taches` | Liste des tâches, avec filtre par statut et pages |
| `/taches/nouvelle` | Création d'une tâche |
| `/taches/{id}` | Modification d'une tâche |
| `/compte` | Compte, avec suppression du compte |

Une autre adresse répond 404.

La connexion reste active quand on recharge la page dans le même onglet, pendant une heure au plus. Dans un nouvel onglet, ou après avoir fermé le navigateur, il faut se reconnecter.

Navigateurs visés : les deux dernières versions de Chrome, Edge, Firefox et Safari. Seul Chrome est testé automatiquement (voir Tests).

## Routes

| Méthode | Chemin | Accès | Succès | Erreurs possibles |
|---|---|---|---|---|
| POST | `/api/register` | Public | 201 | 400, 415, 422, 429 |
| POST | `/api/login` | Public | 200 | 400, 401, 429 |
| POST | `/api/logout` | Jeton | 204 | 401 |
| GET | `/api/tasks` | Jeton | 200 | 401, 422 |
| POST | `/api/tasks` | Jeton | 201 (+ `Location`) | 400, 401, 415, 422 |
| GET | `/api/tasks/{id}` | Jeton | 200 | 401, 404 |
| PATCH | `/api/tasks/{id}` | Jeton | 200 | 400, 401, 404, 415, 422 |
| DELETE | `/api/tasks/{id}` | Jeton | 204 | 401, 404 |
| POST | `/api/account/delete` | Jeton | 204 | 400, 401, 403, 415, 422, 429 |

« Jeton » signifie : en-tête `Authorization: Bearer <jeton>`. Le jeton vient de `/api/login`.

Les requêtes avec corps envoient du JSON (`Content-Type: application/json`). Les corps doivent être en UTF-8 : sous Windows, un outil en ligne de commande peut mal encoder les accents, dans ce cas envoyez le corps depuis un fichier UTF-8.

Les exemples ci-dessous utilisent des données fictives (`example.com`). Les valeurs entre `<>` sont à remplacer.

### Inscription

Requête :

```http
POST /api/register HTTP/1.1
Host: 127.0.0.1:8000
Content-Type: application/json

{"email": "alice@example.com", "password": "mot-de-passe-long-1"}
```

Réponse, `201 Created` :

```json
{"id": 1, "email": "alice@example.com"}
```

Le mot de passe n'est jamais renvoyé. L'e-mail est enregistré en minuscules. Le mot de passe fait au moins 12 caractères et 72 octets au plus.

Limite : 5 tentatives par heure et par adresse IP. Toutes les tentatives comptent, y compris celles qui sont refusées (400, 415, 422). L'heure commence à la première tentative. Une fois la limite atteinte, la réponse est `429 Too Many Requests` avec l'en-tête `Retry-After` (délai en secondes) et un corps `application/problem+json` qui dit « trop de requêtes » sans détail sur les données envoyées. Une réponse 429 n'est pas comptée, donc insister ne prolonge pas le blocage.

### Connexion

Requête :

```http
POST /api/login HTTP/1.1
Host: 127.0.0.1:8000
Content-Type: application/json

{"email": "alice@example.com", "password": "mot-de-passe-long-1"}
```

Réponse, `200 OK` :

```json
{"token": "<64 caractères hexadécimaux>", "tokenType": "Bearer", "expiresIn": 3600}
```

Le jeton est valable une heure. Il est renvoyé une seule fois : la base ne garde que son empreinte SHA-256. Il n'existe pas de route pour le renouveler : il faut se reconnecter.

### Déconnexion

Ferme le jeton présenté dans l'en-tête `Authorization`. Les autres jetons du même compte, et ceux des autres comptes, restent valables. Pas de corps.

Requête :

```http
POST /api/logout HTTP/1.1
Host: 127.0.0.1:8000
Authorization: Bearer <jeton>
```

Réponse, `204 No Content`, sans corps.

Un jeton absent, inconnu, mal formé, expiré ou déjà fermé donne `401` (même réponse que pour les autres routes protégées). Pour reprendre la main, il faut se reconnecter avec `/api/login`.

### Suppression de compte

Supprime le compte du jeton présenté, avec toutes ses tâches et tous ses jetons. Le mot de passe du compte est demandé pour confirmer. Le compte visé est toujours celui du jeton : aucun identifiant ni e-mail n'est lu dans la requête.

Requête :

```http
POST /api/account/delete HTTP/1.1
Host: 127.0.0.1:8000
Content-Type: application/json
Authorization: Bearer <jeton>

{"password": "mot-de-passe-long-1"}
```

Réponse, `204 No Content`, sans corps.

La suppression est immédiate et définitive. Le compte, ses tâches et tous ses jetons sont effacés ensemble : les connexions ouvertes sur tous les appareils cessent de fonctionner. L'e-mail peut servir à une nouvelle inscription aussitôt ; la nouvelle inscription repart d'un compte vide.

Mauvais mot de passe : `403` avec le détail `Mot de passe incorrect.`, et rien n'est supprimé. Le mot de passe n'a pas de règle de longueur ici : un mot de passe trop court est simplement incorrect.

Limite : 5 tentatives par minute et par compte, quel que soit le jeton ou l'adresse IP utilisés. Comptent les demandes au corps valide, bon ou mauvais mot de passe. Ne comptent pas : les `401` (jeton refusé avant la route), les `400`, `415` et `422`, et les `429` eux-mêmes. La minute commence à la première tentative comptée. Une fois la limite atteinte, même le bon mot de passe reçoit `429 Too Many Requests` avec l'en-tête `Retry-After` (délai en secondes) et `Cache-Control: no-store`. Un autre compte n'est pas bloqué.

### Créer une tâche

Requête :

```http
POST /api/tasks HTTP/1.1
Host: 127.0.0.1:8000
Content-Type: application/json
Authorization: Bearer <jeton>

{"title": "Acheter du lait", "priority": "haute", "dueDate": "2027-01-31"}
```

Réponse, `201 Created`, avec l'en-tête `Location: /api/tasks/1` :

```json
{"id": 1, "title": "Acheter du lait", "description": null, "status": "a_faire", "priority": "haute", "dueDate": "2027-01-31"}
```

Seul `title` est obligatoire. Les valeurs par défaut sont `status` = `a_faire` et `priority` = `normale`. Règles :

- `title` : 1 à 120 caractères, pas seulement des espaces.
- `description` : facultative, 2000 caractères au plus, ou `null`.
- `status` : `a_faire`, `en_cours` ou `terminee`.
- `priority` : `basse`, `normale` ou `haute`.
- `dueDate` : date `AAAA-MM-JJ`, passée ou future, ou `null`.

### Lister les tâches

Requête :

```http
GET /api/tasks?status=a_faire&page=1 HTTP/1.1
Host: 127.0.0.1:8000
Authorization: Bearer <jeton>
```

Réponse, `200 OK` :

```json
{
  "items": [
    {"id": 1, "title": "Acheter du lait", "description": null, "status": "a_faire", "priority": "haute", "dueDate": "2027-01-31"}
  ],
  "page": 1,
  "perPage": 20,
  "total": 1
}
```

Les tâches sont classées de la plus récente à la plus ancienne, 20 par page. `status` est facultatif. Une page au-delà de la dernière renvoie `items` vide, avec le vrai `total`.

## Erreurs

Toutes les erreurs de `/api` ont le type `application/problem+json` et contiennent `type`, `title`, `status` et `detail`. Elles ne contiennent jamais de trace ni de nom de classe.

Erreur de validation, `422 Unprocessable Entity` : la réponse liste chaque champ en erreur dans `violations`. Exemple pour `POST /api/register` avec un e-mail mal formé et un mot de passe trop court :

```json
{
  "type": "about:blank",
  "title": "Données invalides",
  "status": 422,
  "detail": "Les données envoyées sont invalides.",
  "violations": [
    {"propertyPath": "email", "title": "L'e-mail n'est pas valide."},
    {"propertyPath": "password", "title": "Le mot de passe doit contenir au moins 12 caractères."}
  ]
}
```

Les autres codes :

- `400` : corps JSON illisible, ou JSON qui n'est pas un objet.
- `401` : jeton absent, inconnu, mal formé, expiré ou déjà fermé par une déconnexion, ou identifiants refusés. La réponse est identique dans les deux cas de connexion.
- `403` : mot de passe incorrect pour la suppression de compte (`/api/account/delete`). La réponse ne dit rien de plus.
- `404` : tâche inexistante ou appartenant à un autre utilisateur. La réponse est la même dans les deux cas.
- `415` : corps envoyé sans `Content-Type: application/json`.
- `429` : trop de tentatives de connexion, d'inscription ou de suppression de compte. L'en-tête `Retry-After` indique le délai en secondes.

## Limites connues

- Un message d'inscription révèle qu'un e-mail existe déjà (CA2 le demande). Le temps de réponse à la connexion peut aussi le laisser deviner.
- La connexion est limitée à 5 échecs par minute pour un couple e-mail et IP et à 25 tentatives par minute pour une même IP.
- L'inscription est limitée à 5 tentatives par heure et par IP. Les limites de cette règle :
  - une origine peut faire 4 tentatives en fin d'heure puis 5 au début de l'heure suivante ;
  - plusieurs personnes derrière une même adresse partagent la limite ; un abuseur peut changer d'adresse, surtout en IPv6 ;
  - derrière un proxy, tous les visiteurs auraient une seule adresse. Avant un tel déploiement, il faut définir `SYMFONY_TRUSTED_PROXIES` et `SYMFONY_TRUSTED_HEADERS` avec l'adresse exacte du proxy. Sans cela, `X-Forwarded-For` est ignoré ;
  - lecture et écriture du compteur ne sont pas atomiques : des requêtes simultanées peuvent dépasser 5 ;
  - les compteurs sont dans un cache fichier local : ils ne sont pas partagés entre plusieurs serveurs.
- Pas de plafond du nombre de jetons par utilisateur.
- HTTPS est obligatoire dès que l'API n'est plus sur le poste local.
- Les tâches n'ont pas de date de création.
- La migration n'a pas de retour arrière (`down()` est refusé) : une correction passe par une nouvelle migration.
- Le projet n'utilise que des comptes fictifs ; le RGPD reste à traiter avant une ouverture au public.
- Suppression de compte :
  - le journal binaire MySQL peut garder les lignes supprimées (e-mail et mot de passe haché compris) pendant 30 jours par défaut, et les sauvegardes ne sont pas effacées par la suppression ;
  - le compteur de tentatives n'est pas atomique : des requêtes simultanées peuvent dépasser 5 essais ;
  - qui détient un jeton volé peut bloquer la suppression une minute à la fois, jusqu'à l'expiration du jeton (une heure) ;
  - si la suppression répond `500` (rare : le second essai a aussi échoué), reconnectez-vous ou réessayez. En cas d'interblocage, l'instruction est annulée : le compte existe toujours.

### Interface web

Trois limites acceptées par la cliente (ADR 004, section 5) :

- Onglet dupliqué ou rouvert : certains navigateurs copient la session dans le nouvel onglet ou la restaurent. Elle reste valable jusqu'à une heure. Sur un appareil partagé, déconnectez-vous.
- Déconnexion sans réseau : l'appareil oublie le jeton, mais le serveur l'accepte jusqu'à son expiration.
- Coupure pendant une création : la tâche a pu être enregistrée. Réessayer peut la créer une seconde fois, l'API ne l'empêche pas.

Autres points :

- Les fichiers de `public/build/` sont servis par `php -S` sans en-têtes de sécurité ni règle de cache. Les en-têtes ne sont posés que sur la page HTML.
- Avant tout autre serveur que ce serveur local, il faut `APP_ENV=prod` et `APP_DEBUG=0`, reposer les en-têtes (y compris sur `/build/`), ajouter HTTPS et renvoyer les adresses inconnues vers `index.php`.
- Ces contrôles ne sont pas automatisés, et ne sont pas tous faits : lecteur d'écran, Firefox, Safari, téléphone réel.

## Tests

```
php bin/phpunit
```

Les tests utilisent la base `pilote_test`, jamais `pilote`. Avant chaque lancement, ils suppriment puis recréent le schéma de `pilote_test` avec les migrations. Ils ont donc besoin de MySQL lancé (voir Installation).

Tests de l'interface web (Playwright) :

```
npm run build
npm run test:web
```

`npm run test:web` vérifie d'abord les types des tests, puis lance Playwright avec le Chrome déjà installé sur le poste : aucun navigateur n'est téléchargé. Playwright lance un serveur sur `127.0.0.1:8001` en environnement `test`. Avant les tests, il vérifie que `/_error/500` répond 404 (cette route n'existe qu'en développement) et s'arrête sinon. Un parcours utilise la vraie API et la base `pilote_test`.

Ne lancez pas `npm run test:web` en même temps que `php bin/phpunit` : les deux utilisent `pilote_test`.

## Arrêt

```
docker compose stop
```
