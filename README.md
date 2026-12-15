# symfony-pilote

API de gestion des tâches personnelles, où chaque utilisateur organise son travail.

Le projet est en préparation : l'API n'est pas encore développée.

## Prérequis

- PHP 8.4 avec les extensions `intl`, `mbstring`, `pdo_mysql` et `zip`
- Composer 2
- Docker Desktop

## Installation

```
composer install
php bin/preparer-env.php
docker compose up -d --wait
```

`preparer-env.php` crée les fichiers de configuration locaux avec des mots de passe aléatoires. Ils ne sont jamais versionnés.

MySQL écoute sur `127.0.0.1:3307`. L'utilisateur de développement n'a pas le droit `DROP`.

## Tests

```
php bin/phpunit
```

Les tests utilisent une base séparée, `pilote_test`.

## Arrêt

```
docker compose stop
```
