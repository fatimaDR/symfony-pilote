# Changelog

## Non publié

### Ajouté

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

### Sécurité

- Un jeton n'est jamais stocké en clair : seule son empreinte SHA-256 est en base.
- Les échecs d'authentification donnent la même réponse 401, quelle qu'en soit la cause (compte inconnu, mauvais mot de passe, jeton absent, inconnu ou expiré).
- Les réponses de connexion et de jeton portent `Cache-Control: no-store`.
- Le propriétaire d'une tâche n'est jamais lu dans la requête ; une tâche d'un autre utilisateur donne la même 404 qu'une tâche inexistante.
- Les jetons expirés sont supprimés à chaque connexion.
- Les mots de passe sont hachés ; le mot de passe n'est jamais renvoyé.
