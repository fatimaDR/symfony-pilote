# symfony-pilote

API de gestion des tâches personnelles, et son interface web. Chaque utilisateur a un compte et ne voit que ses propres tâches.

Le dépôt contient deux applications indépendantes. Elles communiquent seulement par l'API HTTP.

```
backend/     API Symfony (PHP) : routes /api, base MySQL, migrations, tests PHPUnit
frontend/    Interface React et TypeScript, compilée par Vite, tests Playwright
docs/        Spécifications et décisions d'architecture (ADR)
.github/     Intégration continue (CI et contrôles de sécurité)
```

## Démarrage rapide

Il faut deux terminaux. Les prérequis sont dans le README de chaque application.

Backend, API sur `http://127.0.0.1:8000` :

```
cd backend
composer install
php bin/preparer-env.php
docker compose up -d --wait
php bin/console doctrine:migrations:migrate --no-interaction
php -S 127.0.0.1:8000 -t public
```

Frontend, interface sur `http://127.0.0.1:5173` :

```
cd frontend
npm ci --ignore-scripts
npm run dev
```

Ouvrez `http://127.0.0.1:5173`. Avec les adresses par défaut, aucun autre réglage n'est nécessaire. Utilisez `127.0.0.1` et non `localhost` : l'API n'autorise que l'origine `http://127.0.0.1:5173`.

## Documentation

- [README du backend](backend/README.md) : installation, base et migrations, API, erreurs, données personnelles, tests PHPUnit.
- [README du frontend](frontend/README.md) : adresse de l'API, écrans, build, en-têtes de sécurité, tests Playwright.
- [Spécifications](docs/specs/) et [décisions d'architecture (ADR)](docs/adr/), numérotées de 001 à 007.
- Séparation du frontend et du backend : [spécification 007](docs/specs/007-separation-front-back.md) et [ADR 007](docs/adr/007-separation-front-back.md).
- Registre des traitements de données personnelles : [docs/registre-traitements.md](docs/registre-traitements.md).

## Fusion de la pull request de séparation

La pull request qui sépare le frontend et le backend doit être fusionnée avec « Create a merge commit », et non « Squash ». Le commit de déplacement ne doit contenir que des renommages (`git mv`). Un squash fondrait les déplacements et les modifications en un seul commit, ce qui fait perdre l'historique des fichiers déplacés (`git log --follow`). Voir [ADR 007, section 3](docs/adr/007-separation-front-back.md).
