# ADR 003 - Suppression de compte

## 1. Statut

Accepté par la cliente le 2026-12-17, y compris l'erreur 500 rare et la trace dans le journal binaire (section 5). Ce plan suit les recommandations de la section 5 de la spécification.

## 2. Contexte

Spécification : [003-suppression-compte.md](../specs/003-suppression-compte.md) (CA37 à CA49). Cet ADR complète les ADR [001](001-api-gestion-taches.md) et [002](002-deconnexion-limite-inscriptions.md), qui restent en vigueur. Les clés étrangères de `access_token` et de `task` vers `app_user` sont déjà en `ON DELETE CASCADE` (`migrations/Version20261216000034.php`). **Aucun paquet, aucune migration, aucune variable d'environnement.**

## 3. Décision

**Route : `POST /api/account/delete`**, corps `{"password": "..."}`, réponse 204 sans corps.
- Le compte visé est toujours celui du jeton (`#[CurrentUser]`) ; aucun identifiant ni e-mail n'est lu dans la requête (CA46). Le pare-feu `api` couvre déjà la route : sans jeton valide, 401 avant le contrôleur (CA45). `security.yaml` ne change pas.
- `POST` plutôt que `DELETE` : HTTP ne définit pas le sens d'un corps de requête `DELETE`, et un intermédiaire peut le refuser. `/api/logout` suit déjà ce modèle.

| Cas | Réponse |
|---|---|
| Mauvais mot de passe | 403, `detail` : « Mot de passe incorrect. », sans `violations` ni `WWW-Authenticate` |
| Champ absent, `null`, vide ou d'un autre type | 422, violation sur `password` |
| Corps illisible ; corps non JSON | 400 ; 415 (`JsonBodyReader`) |
| Trop d'échecs | 429, `Retry-After` en secondes, `Cache-Control: no-store` |

Le DTO ne reprend pas les règles de longueur de l'inscription : un mot de passe trop court est seulement incorrect (403).

**Ordre dans le contrôleur** : lecture du corps, validation, `consume()`, vérification par `UserPasswordHasherInterface::isPasswordValid()`, suppression, `reset()`.

**Suppression : une seule instruction SQL.** `UserRepository::deleteById()` exécute un `DELETE` en DQL, comme `AccessTokenRepository::deleteByHash()`. Doctrine le traduit en un seul `DELETE FROM app_user` (lu dans `SqlWalker`) ; MySQL supprime jetons et tâches par cascade, tout ou rien (essai 1). Zéro ligne supprimée (double demande simultanée) donne aussi 204.

**Limiteur `account_deletion`**, dans `rate_limiter.yaml` : `fixed_window`, `limit: 5`, `interval: '1 minute'`, injecté par `RateLimiterFactoryInterface $accountDeletionLimiter`.
- **Clé** : l'identifiant du compte. Changer d'adresse IP ou de jeton ne donne donc pas d'essais en plus, et aucun e-mail n'entre dans le cache. Le compteur est distinct de ceux de la connexion.
- **Compté** : toute tentative dont le corps est valide, *avant* la vérification, comme le fait `LoginThrottlingListener`. Un succès supprime le compte et le compteur : seuls les échecs pèsent donc. Les 400, 415 et 422 ne comptent pas, car ils n'apprennent rien sur le mot de passe.
- **Remise à zéro** : après une suppression réussie, ou à la fin de la minute ouverte par le premier essai. Un refus 429 ne prolonge pas le blocage.

**Requête du même compte en cours pendant la suppression**
- *Création de tâche ou connexion déjà authentifiée* : si son `INSERT` passe avant, la cascade efface la ligne ; s'il passe après, la clé étrangère le refuse (essais 2 et 3). Rien ne survit. Dans le second cas, la réponse est un **500** générique de `ApiExceptionListener`, pas un 401. Accepté : fenêtre très courte, compte déjà supprimé, aucune donnée écrite.
- *Modification de tâche* : elle peut répondre 200 sans rien enregistrer. *Lecture* : liste vide ou 404.
- *Toute requête authentifiée après la suppression* : 401 (CA41).
- *Connexion de n'importe quel utilisateur* : elle purge les jetons expirés, et peut croiser la suppression en verrouillant les mêmes lignes dans un autre ordre. MySQL annule alors l'une des deux (erreur 1213, reproduite par un essai synchronisé : essai 7). La connexion ignore cet échec de purge, la suivante la refera ; la suppression est réessayée une fois. Un second échec donne un 500, et le compte existe toujours. Ce second échec a été observé quand les deux requêtes parcourent les jetons en sens opposés (essai 9), pas dans l'ordre normal (essai 10) : les jetons durent tous une heure, donc ils expirent dans l'ordre de leur création. Accepté par la cliente le 2026-12-17 : cas rare, rien n'est perdu, il suffit de recommencer.

## 4. Alternatives écartées

- **`DELETE /api/account` avec corps** : plus proche de nos conventions, mais corps sans sens défini en HTTP. Symfony le lirait.
- **401 pour un mauvais mot de passe** : confondu avec « non connecté » ; un client pourrait effacer un jeton encore valable.
- **422 pour un mauvais mot de passe** : confondu avec un champ mal rempli (CA43).
- **Contrainte `UserPassword`** : la vérification aurait lieu pendant la validation, donc avant le limiteur.
- **`EntityManager::remove()`** : même effet, mais passe par l'unité de travail sans utilité ici.
- **Supprimer tâches et jetons par des requêtes séparées** : redondant avec la cascade, et demande une transaction.
- **Réutiliser le compteur de connexion** : sa clé contient l'IP, et un blocage ici empêcherait de se connecter.
- **Compter après la vérification** : des requêtes simultanées ne seraient pas comptées à temps.
- **Transformer l'erreur de clé étrangère en 401** : code en plus pour un cas rare ; à ajouter si la cliente refuse le 500.

## 5. Conséquences

- **Avantages** : un contrôleur, un DTO, une méthode et quatre lignes de configuration. L'e-mail est libre aussitôt (CA47, CA48).
- **Sans verrou** : le compteur n'est pas atomique ; des requêtes simultanées peuvent dépasser 5 essais. Même limite et même remède (`symfony/lock`) que l'ADR 002.
- **Blocage par un tiers** : qui détient un jeton volé peut bloquer la suppression une minute à la fois. Le jeton expire au bout d'une heure.

**Ce qui reste après la suppression (CA38)** : rien dans les tables. Hors des tables :
- *Cache* : le compteur `account_deletion` est effacé (essai 4) ; une requête simultanée peut le réécrire, avec le seul identifiant numérique. Les compteurs de connexion n'ont qu'une empreinte tronquée de l'e-mail et de l'IP, celui d'inscription a l'IP en clair, sans lien avec le compte. Un compteur expiré reste sur le disque jusqu'à sa relecture ou `php bin/console cache:pool:prune` (essai 5).
- *Journaux PHP* : le code ajouté n'écrit rien. Par défaut seules les erreurs sont écrites, et le message de clé étrangère ne contient pas l'e-mail (essai 2).
- *Journal binaire de MySQL* : il peut garder les lignes supprimées, e-mail et mot de passe haché compris, 30 jours par défaut (essai 6). Comme les sauvegardes, c'est hors périmètre (section 4 de la spécification), mais à régler avant d'accueillir de vrais utilisateurs.

**Vérifié par un essai** le 2026-12-17, sur la base de test :

| N° | Affirmation | Résultat |
|---|---|---|
| 1 | Cascade en une instruction, tout ou rien | Tâches et jetons : 0 après le `DELETE`, tous revenus après `ROLLBACK`, 0 après le `DELETE` définitif |
| 2 | Tâche insérée pendant une suppression en cours | L'insertion attend, puis erreur 1452 ; aucune tâche |
| 3 | Suppression pendant l'insertion d'une tâche | La suppression attend, puis efface le compte et la tâche |
| 4 | Cinq essais acceptés, sixième refusé | Confirmé ; `reset()` efface le fichier du compteur |
| 5 | `cache:pool:prune` traite les compteurs | `cache.rate_limiter` est bien nettoyé |
| 6 | Journal binaire de MySQL | Actif, lignes complètes, gardé 30 jours |
| 7 | Suppression et purge au même instant (trouvé à la relecture) | Interblocage dans 4 essais sur 8 ; la purge est annulée, le compte est supprimé |
| 8 | Par l'API, croisement forcé par un verrou tiers, 6 tours | Connexion : 500 avant la correction, 200 après, 6 fois sur 6 |
| 9 | Par l'API, 10 000 jetons expirés parcourus en sens opposés | Avant, sur 25 tours : 5 connexions et 6 suppressions en 500. Après, sur 50 tours : aucune connexion, 7 suppressions en 500 (second interblocage) |
| 10 | Par l'API, jetons dans l'ordre normal, 25 tours | Aucune erreur, avant comme après |

**Si la cliente choisit autrement** (questions de la section 5 de la spécification)

| Question | Changement |
|---|---|
| 1. Pas de mot de passe | Ni corps, ni DTO, ni limiteur ; CA42 à CA44 retirés |
| 2. Délai de grâce | Nouvel ADR : migration (date de demande), annulation, purge planifiée |
| 3. Ne fermer que la connexion utilisée | Incompatible avec la clé étrangère des jetons ; déconseillé |
| 4. Bloquer l'e-mail | Migration (liste d'empreintes) et `UserRegistrar` ; CA47 et CA48 à réécrire |
| 5. Autre seuil ou délai | Deux valeurs dans `rate_limiter.yaml` et les tests |
| 8. Même réponse que « non connecté » | 401 au lieu de 403 ; CA42 à réécrire |

Les questions 6 et 7 ne changent pas ce plan.

## 6. Tâches

À faire dans cet ordre.

| N° | Rôle | Fichiers | CA | Critère de fin |
|---|---|---|---|---|
| 1 | backend-developer | `config/packages/rate_limiter.yaml`, `src/Controller/AccountDeletionController.php`, `src/Dto/AccountDeletionInput.php`, `src/Repository/UserRepository.php`, `src/Security/LoginSuccessHandler.php`, `tests/Functional/{AccountDeletionTest,LoginTest}.php` | 37 à 49 | Cas ci-dessous testés ; `php bin/phpunit` et `php bin/console lint:container` au vert |
| 2 | documentation-agent | `README.md`, `CHANGELOG.md` | - | Route, codes 403 et 429 et limites de la section 5 décrits ; la mention « Pas de suppression de compte par l'API » retirée, celle sur le RGPD gardée |

Cas à tester dans la tâche 1 :
- **Succès** : 204 sans corps, avec et sans tâches ; aucune ligne du compte dans les trois tables ; les deux jetons du compte donnent le 401 d'un jeton inconnu ; l'ancienne connexion donne le 401 habituel ; le compteur `account_deletion` n'existe plus.
- **Refus** : 403, 400, 415, 422 et 401 (jeton absent, inconnu, mal formé, expiré, fermé) laissent les trois tables inchangées.
- **Limite** : après cinq 403, le bon mot de passe donne 429 avec `Retry-After` entre 1 et 61, même avec un autre jeton ou une autre `REMOTE_ADDR` ; un autre compte n'est pas bloqué ; cinq 422 ne bloquent pas ; suppression possible après le délai (fenêtre `Window` datée, clé `account_deletion-<id>`, comme dans `RegisterTest`).
- **Autrui** : l'e-mail, l'identifiant et le mot de passe d'un autre compte dans le corps ne suppriment rien chez lui ; après une suppression, ses lignes sont inchangées.
- **Réinscription** : même e-mail accepté, liste de tâches vide, ancienne tâche en 404 ; après un 403, l'e-mail reste refusé (422).

Après la tâche 1 : relecture par code-reviewer et security-engineer, sans écriture. Ni database-engineer ni qa-engineer : le schéma ne change pas, et un seul rôle suffit pour le code et ses tests.
