# symfony-pilote

API de gestion des tâches personnelles, où chaque utilisateur organise son travail. Chaque utilisateur a un compte et ne voit que ses propres tâches.

Les spécifications et la décision d'architecture sont dans `docs/specs/001-gestion-taches.md` et `docs/adr/001-api-gestion-taches.md`.

## Prérequis

- PHP 8.4 avec les extensions `intl`, `mbstring`, `pdo_mysql` et `zip`
- Composer 2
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

## Lancement local

Aucun outil en plus : le serveur PHP intégré suffit.

```
php -S 127.0.0.1:8000 -t public
```

L'API répond alors sur `http://127.0.0.1:8000/api/...`. La base doit être lancée et migrée (voir Installation).

## Routes

| Méthode | Chemin | Accès | Succès | Erreurs possibles |
|---|---|---|---|---|
| POST | `/api/register` | Public | 201 | 400, 415, 422 |
| POST | `/api/login` | Public | 200 | 400, 401, 429 |
| GET | `/api/tasks` | Jeton | 200 | 401, 422 |
| POST | `/api/tasks` | Jeton | 201 (+ `Location`) | 400, 401, 415, 422 |
| GET | `/api/tasks/{id}` | Jeton | 200 | 401, 404 |
| PATCH | `/api/tasks/{id}` | Jeton | 200 | 400, 401, 404, 415, 422 |
| DELETE | `/api/tasks/{id}` | Jeton | 204 | 401, 404 |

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
- `401` : jeton absent, inconnu, mal formé ou expiré, ou identifiants refusés. La réponse est identique dans les deux cas de connexion.
- `404` : tâche inexistante ou appartenant à un autre utilisateur. La réponse est la même dans les deux cas.
- `415` : corps envoyé sans `Content-Type: application/json`.
- `429` : trop de tentatives de connexion. L'en-tête `Retry-After` indique le délai en secondes.

## Limites connues

- Un message d'inscription révèle qu'un e-mail existe déjà (CA2 le demande). Le temps de réponse à la connexion peut aussi le laisser deviner.
- L'inscription n'est pas limitée. La connexion l'est : 5 échecs par minute pour un couple e-mail et IP, et 25 tentatives par minute pour une même IP.
- Pas de déconnexion : un jeton reste valable jusqu'à son expiration.
- Pas de plafond du nombre de jetons par utilisateur.
- HTTPS est obligatoire dès que l'API n'est plus sur le poste local.
- Les tâches n'ont pas de date de création.
- La migration n'a pas de retour arrière (`down()` est refusé) : une correction passe par une nouvelle migration.
- Pas de suppression de compte par l'API. Le projet n'utilise que des comptes fictifs ; le RGPD reste à traiter avant une ouverture au public.

## Tests

```
php bin/phpunit
```

Les tests utilisent la base `pilote_test`, jamais `pilote`. Avant chaque lancement, ils suppriment puis recréent le schéma de `pilote_test` avec les migrations. Ils ont donc besoin de MySQL lancé (voir Installation).

## Arrêt

```
docker compose stop
```
