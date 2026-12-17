# ADR 002 - Déconnexion et limitation des inscriptions

## 1. Statut

Proposé. La spécification n'est pas encore validée : ce plan suit les hypothèses recommandées de sa section 5.

## 2. Contexte

Spécification : [002-deconnexion-limite-inscriptions.md](../specs/002-deconnexion-limite-inscriptions.md) (CA23 à CA36). Cet ADR complète l'[ADR 001](001-api-gestion-taches.md), qui reste en vigueur : jeton opaque haché dans `access_token`, erreurs en `application/problem+json`, `symfony/rate-limiter` déjà installé. **Aucun paquet, aucune migration, aucune variable d'environnement.**

## 3. Décision

**Déconnexion : `POST /api/logout`, sans corps, réponse 204.**
- Un contrôleur dédié supprime la ligne du jeton utilisé. Le pare-feu `api` et la règle `^/api` → `ROLE_USER` couvrent déjà la route : jeton absent, inconnu, mal formé, expiré ou déjà fermé donne le 401 existant (CA24, CA26). `security.yaml` ne change pas.
- Le jeton est relu avec l'extracteur du pare-feu, `security.access_token_extractor.header` (injecté par `#[Autowire(service: ...)]`), puis haché en SHA-256 et supprimé par `AccessTokenRepository::deleteByHash()`. Aucune autre donnée de la requête n'est lue : on ne peut fermer que le jeton que l'on présente (CA27, CA28).
- Deux déconnexions simultanées avec le même jeton peuvent donner deux 204 : le résultat est le même.

**Limite d'inscription : limiteur natif `registration`**, dans `config/packages/rate_limiter.yaml` : `fixed_window`, `limit: 5`, `interval: '1 hour'`.
- **Place** : `consume()` est la première instruction de `RegisterController`, avant la lecture du corps. Toute requête `POST` compte, y compris 400, 415 et 422 (CA32), et une origine bloquée n'apprend rien sur ses données (CA36). Service injecté : `RateLimiterFactoryInterface $registrationLimiter` (l'alias sur la classe `RateLimiterFactory` est déprécié).
- **Clé** : `$request->getClientIp()`. Le compteur est distinct de ceux de la connexion (CA34, CA35).
- **Refus** : `ProblemResponse(429)` avec `Retry-After` en secondes (`getRetryAfter()` moins l'heure actuelle, minimum 1) et `Cache-Control: no-store`, comme pour la connexion. Le corps dit « trop de requêtes » ; le délai est dans l'en-tête.
- **Politique** : l'heure commence à la première tentative. Un refus n'est pas enregistré, donc insister ne prolonge pas le blocage, et les 5 tentatives reviennent à la fin du délai (CA33). C'est aussi la politique de `login_throttling`.

**Tests** : la limite reste de 5 par heure en test. `ApiTestCase::setUp()` vide `cache.rate_limiter` avant chaque test, comme le font déjà `LoginTest` et `TaskJourneyTest`, dont la copie est retirée. Aucun test actuel ne fait plus de 3 inscriptions. Une autre origine se simule avec `REMOTE_ADDR`. Le délai écoulé (CA33) se teste sans attendre, en enregistrant par `CacheStorage` une fenêtre `Window` pleine et datée de plus d'une heure (clé `registration-127.0.0.1`).

## 4. Alternatives écartées

- **`logout` natif du pare-feu** : son écouteur répond sans exiger d'utilisateur connecté, donc pas de 401 (CA26), et il faudrait quand même écrire la suppression du jeton.
- **`DELETE /api/tokens/{id}`** : expose un identifiant de jeton et ouvre la gestion à distance, hors périmètre.
- **`sliding_window`** : évite la rafale entre deux fenêtres, mais ne garantit pas non plus 5 par heure glissante et ne rend ensuite qu'une tentative toutes les 12 minutes environ.
- **`token_bucket` au fil de l'eau** : accorde une sixième tentative après 12 minutes, contraire à CA31.
- **Écouteur ou pare-feu dédié à la limite** : plus de code pour une seule route.
- **Limite relevée ou désactivée en test** : la vraie configuration ne serait plus vérifiée.
- **`symfony/lock`** : un paquet de plus pour un dépassement faible à l'échelle du pilote.

## 5. Conséquences

- **Avantages** : peu de code, mécanismes déjà en place, une seule ligne à modifier pour changer la limite.
- **Fenêtre fixe** : une origine peut faire 4 tentatives en fin de fenêtre puis 5 au début de la suivante. CA31 est donc garanti par heure ouverte à la première tentative, pas sur toute heure glissante. À faire confirmer par la cliente.
- **Sans verrou** : lecture et écriture du compteur ne sont pas atomiques ; des requêtes simultanées peuvent dépasser 5. Même limite que la connexion aujourd'hui. Avant une ouverture au public : `symfony/lock`, repris automatiquement par le limiteur une fois activé.
- **Proxy** : sans proxy de confiance, `X-Forwarded-For` est ignoré, donc on ne peut pas falsifier son origine. Mais derrière un proxy, tous les visiteurs partageraient une seule adresse, donc 5 inscriptions par heure au total. Avant un tel déploiement, définir `SYMFONY_TRUSTED_PROXIES` et `SYMFONY_TRUSTED_HEADERS`, lues nativement par Symfony 7.4, avec l'adresse exacte du proxy.
- **Adresses** : un réseau partagé partage la limite ; un abuseur en IPv6 change facilement d'adresse. Accepté pour le pilote (section 5, question 3).
- **Compteurs dans le cache fichier** : `cache:clear` les remet à zéro, et ils ne sont pas partagés entre plusieurs serveurs.

**Si la cliente choisit autrement** (numéros de la section 5 de la spécification)

| Question | Changement |
|---|---|
| 1. Fermer toutes les connexions | Tâche 1 : supprimer par utilisateur ; CA27 à réécrire |
| 2. Autre nombre ou durée | Tâche 2 : une ligne de configuration et les tests |
| 3. Autre origine | Tâche 2 : clé du limiteur à revoir |
| 4. Compter les seuls comptes créés | Tâche 2 : vérifier le solde au début, consommer après création ; CA32 à réécrire |
| 5. Valider avant de limiter | Tâche 2 : déplacer `consume()` ; CA32 et CA36 à réécrire |
| 6. Déconnexion répétée acceptée | Tâche 1 : la route doit échapper au 401 du pare-feu, donc `security.yaml` change ; CA26 à réécrire |
| 7. Ne pas indiquer le délai | Tâche 2 : retirer `Retry-After` ; CA31 à réécrire |

La question 8 ne change pas ce plan.

## 6. Tâches

À commencer après validation de la spécification, dans cet ordre. Les tâches 1 et 2 se terminent avec `php bin/phpunit` et `php bin/console lint:container` au vert.

| N° | Rôle | Fichiers | CA | Critère de fin |
|---|---|---|---|---|
| 1 | backend-developer | `src/Controller/LogoutController.php`, `src/Repository/AccessTokenRepository.php`, `tests/Functional/LogoutTest.php` | 23 à 29 | 204 sans corps ; l'ancien jeton donne 401 sur les tâches et sur une seconde déconnexion, réponse identique à celle d'un jeton inconnu ; l'autre jeton du même compte et celui d'un autre compte restent valables ; tâches et comptes inchangés ; reconnexion possible |
| 2 | backend-developer | `config/packages/rate_limiter.yaml`, `src/Controller/RegisterController.php`, `tests/Functional/{ApiTestCase,RegisterTest,LoginTest,TaskJourneyTest}.php` | 30 à 36 | Après 5 tentatives mêlant 201, 400, 415 et 422, la sixième, valide, donne 429 avec `Retry-After` entre 1 et 3600 et aucun compte créé ; même corps de 429 avec des données invalides ou un e-mail existant ; autre `REMOTE_ADDR` accepté ; `X-Forwarded-For` falsifié sans effet ; connexion et tâches disponibles pendant le blocage ; inscription possible après le délai |
| 3 | documentation-agent | `README.md`, `CHANGELOG.md` | - | Route de déconnexion, 429 à l'inscription et limites de la section 5 décrits ; les mentions « pas de déconnexion » et « l'inscription n'est pas limitée » retirées |

Après la tâche 2 : relecture par code-reviewer et security-engineer, sans écriture. Pas de tâche séparée pour database-engineer ni qa-engineer : aucun schéma ne change, et un seul rôle suffit pour le code et ses tests.
