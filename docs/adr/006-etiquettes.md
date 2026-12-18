# ADR 006 - Étiquettes

## 1. Statut

Accepté le 2026-12-18 par la cliente, avec les recommandations des cinq questions : « maximum atteint » prioritaire sur le doublon, limite des signes combinants et des emoji acceptée, 404 sans jeton pour une adresse non numérique, `down()` testé sur la base de test seulement, pas d'Infection.

## 2. Contexte

Spécification : [006-etiquettes.md](../specs/006-etiquettes.md) (CA131 à CA184), validée avec toutes les recommandations de sa section 5 : nom seul, 1 à 30 caractères, doublon sans casse ni accents, 50 par compte, 10 par tâche, filtre ET d'au plus 5 étiquettes, suppression qui détache, pas de limite de débit, écran dédié. Les ADR 001 à 005 restent en vigueur. Les points qui comptent ici : `TaskView` est construit à la main, sans entité brute ; `TaskInput` a des champs `mixed` contrôlés par `Sequentially` ; l'unicité de l'e-mail repose sur l'index (`UserRegistrar`) ; la suppression de compte est un seul `DELETE` avec des cascades SQL (ADR 003) ; le registre et la page sont comparés par un test (ADR 005). **Aucun paquet, une migration, aucune variable d'environnement, rien sur la production.** PHP a déjà `intl` et `mbstring` (README, `ci.yml`).

## 3. Décision

**Schéma** (migration `migrations/Version20261218*.php`, générée par `doctrine:migrations:diff` puis relue)

| Table | Colonnes | Clés et index |
|---|---|---|
| `label` | `id` INT UNSIGNED AI, `owner_id` INT UNSIGNED, `name` VARCHAR(120), `name_key` VARCHAR(360) `COLLATE utf8mb4_bin` | unique `uniq_label_owner_key` (`owner_id`, `name_key`) ; `owner_id` vers `app_user` ON DELETE CASCADE |
| `task_label` | `task_id` INT UNSIGNED, `label_id` INT UNSIGNED | clé primaire (`task_id`, `label_id`) ; index `label_id` ; `task_id` vers `task` et `label_id` vers `label`, tous deux ON DELETE CASCADE |

- **Entités.** Nouvelle entité `src/Entity/Label.php`. Elle a les constantes `MAX_PER_OWNER = 50` et `NAME_MAX = 30`, une méthode `rename(name, key)` et pas de côté inverse. `Task` reçoit un `ManyToMany` unidirectionnel `labels`. Il porte un `JoinTable` explicite, avec `onDelete: 'CASCADE'` et `unsigned` sur les deux colonnes, ainsi que la constante `MAX_LABELS = 10` et la méthode `replaceLabels(list<Label>)`, qui fait `clear()` puis des ajouts.
- **Cascades.** Supprimer un compte efface ses étiquettes et ses liens par deux chemins : compte, tâche, lien, et compte, étiquette, lien. Supprimer une étiquette retire ses liens et garde les tâches. Supprimer une tâche retire ses liens et garde les étiquettes (CA143, CA156, CA180).
- **Longueurs.** `name` est stocké tel quel, en NFC. Les 30 « caractères visibles » sont des graphèmes : `Assert\Length(countUnit: Length::COUNT_GRAPHEMES)`. Un emoji composé occupe plusieurs points de code. La colonne admet donc 120 points de code, et un second contrôle, avec le même message, l'impose. `name_key` admet 360 points de code, soit trois fois 120, car le pliage de casse peut allonger le texte.
- **Migration.** Elle se contente de créer deux tables, sans toucher aux tables existantes : aucune perte (CA155), et `labels` vaut `[]` pour les tâches existantes. `isTransactional()` renvoie `false`, comme dans l'ADR 001. `down()` supprime `task_label`, puis `label`. Contrairement à la migration 001, elle est réversible sur une base où l'on a `DROP` (test). Le compte de développement n'a pas ce droit.

**Clé normalisée, calculée en PHP** par `src/Service/LabelNameNormalizer.php` (service sans état) :
- `display(string)` : NFC (`Normalizer::FORM_C`), suite d'espaces `\p{Zs}` remplacée par une espace, puis `trim`. Ce texte est contrôlé, puis enregistré (CA135).
- `key(display)` : `mb_convert_case(…, MB_CASE_FOLD)`, puis NFD, retrait de `\p{Mn}` (accents), puis NFC. Exemples : « Café », « CAFE » et « café » donnent tous `cafe` ; « Straße » donne `strasse`.
- **Pourquoi pas une collation MySQL** (`utf8mb4_0900_ai_ci`, qui ignore déjà casse et accents) :
  - la règle dépendrait de la collation par défaut du serveur, car les tables sont créées sans collation explicite ;
  - elle confond plus que demandé (ligatures, formes pleine chasse, caractères ignorés) ;
  - elle ne se teste pas sans base.

  En PHP, la règle est écrite, testée unitairement et identique en local comme en CI. `name_key` est en `utf8mb4_bin` : l'index unique applique exactement la clé PHP et rien de plus. Cette clé sert aussi au tri alphabétique : « Été » est rangé à « ete » (CA132).

**Routes** (pare-feu `api` inchangé : 401 avant tout le reste, CA164 ; `{id}` limité à `\d{1,10}` comme pour les tâches)

| Route | Succès | Erreurs propres |
|---|---|---|
| `GET /api/labels` | 200 `{"items": [{id, name, taskCount}]}`, trié par `name_key`, sans pagination (au plus 50) | 401 |
| `POST /api/labels` `{name}` | 201 `{id, name, taskCount: 0}` + `Location` | 400, 401, 409, 415, 422 |
| `GET /api/labels/{id}` | 200 `{id, name, taskCount}` (cible de `Location`) | 401, 404 |
| `PATCH /api/labels/{id}` `{name}` | 200 `{id, name, taskCount}` | 400, 401, 404, 409, 415, 422 |
| `DELETE /api/labels/{id}` | 204 | 401, 404 |

- **Contrôleur et service.** `src/Controller/LabelController.php` reste mince. `src/Dto/LabelInput.php` contient `name` en `mixed`, avec `Sequentially` : `NotNull`, `Type('string')`, refus de `\p{Cc}`, `\p{Zl}` et `\p{Zp}`, `NotBlank`, le motif « au moins un caractère visible » de `TaskInput::title`, puis les deux `Length`. Le texte normalisé est passé au DTO avant validation. Les écritures passent par `src/Service/LabelManager.php`.
- **409.** Le corps est en `application/problem+json`. Il a un `detail` fixe et une violation sur `name`, qui permet à l'interface de réutiliser l'affichage par champ. Textes : « Cette étiquette existe déjà. » et « Vous avez atteint le maximum de 50 étiquettes. ». `ProblemResponse` gagne le titre et le détail du code 409.
- **404.** Recherche par `id` **et** propriétaire. La suppression est un `DELETE` en DQL avec les deux conditions ; si aucune ligne n'est supprimée, la réponse est 404. Les cas « autrui » et « inexistant » sont donc identiques (CA144, CA165).

**Plafond de 50 garanti sous concurrence (CA139, CA146).** `LabelManager::create` ouvre `wrapInTransaction` :
1. `UserRepository::lockForUpdate()` : `SELECT id FROM app_user WHERE id = ? FOR UPDATE`, **première instruction** de la transaction. Les créations d'un même compte passent ainsi l'une après l'autre.
2. Comptage des étiquettes : à 50 ou plus, 409 « maximum ».
3. Insertion. Pour un doublon, aucune vérification préalable : `UniqueConstraintViolationException` est attrapée, puis `resetManager()`, et la réponse est 409 « existe déjà », comme dans `UserRegistrar`.

Le renommage ne prend pas le verrou : seul l'index tranche. Renommer en changeant seulement la casse garde la même clé, donc ne crée pas de conflit (CA141). Si une demande est à la fois un doublon et la 51e, la réponse est « maximum ».

**Étiquettes d'une tâche (CA147 à CA156).** La forme de l'entrée est contrôlée avant toute recherche en base ; la propriété des étiquettes est vérifiée à l'enregistrement.
- **Entrée.** `TaskInput` reçoit `labelIds` (`mixed`) et `labelIdsProvided` (`bool`), remplis par `TaskInputReader`. Un `#[Assert\Callback]` ne contrôle `labelIds` que s'il est fourni : liste JSON, entiers strictement positifs uniquement (`null`, texte, décimal et booléen refusés), 10 identifiants distincts au plus. La violation porte toujours le chemin `labelIds`. Les doublons sont retirés en gardant l'ordre (CA151).
- **Vérification de propriété.** Après validation, `LabelRepository::findOwnedByIds(owner, ids)` cherche les étiquettes. S'il en manque une, `UnknownLabelException` est levée, et le contrôleur répond 422 `labelIds` « Étiquette inconnue. ». La réponse est la même pour une étiquette inexistante, supprimée ou d'autrui, et **avant toute écriture** (CA154).
- **Modification.** Dans `wrapInTransaction`, `$em->lock($task, PESSIMISTIC_WRITE)`, puis `replaceLabels()`. Doctrine efface tous les liens de la tâche, puis insère le nouvel ensemble (essai 6). Les remplacements simultanés d'une même tâche passent l'un après l'autre. L'ensemble enregistré est donc toujours celui d'**une** demande, soit 10 étiquettes au plus. Le plafond par tâche ne dépend que de la demande, d'où le code 422 (question 3).
- **Étiquette supprimée entre la vérification et l'écriture.** L'erreur de clé étrangère (`ForeignKeyConstraintViolationException`) est attrapée, puis `resetManager()`, et la réponse est la même 422. La transaction est annulée, donc rien n'est enregistré.
- **`labelIds` absent.** Les liens ne sont pas touchés (CA148).
- **Réponse.** `TaskView` reçoit `labels: list<{id, name}>`, triées par `name_key` en PHP. Le tri est donc le même partout : création, lecture, liste et export (CA147, CA150).

**Filtre ET (CA157 à CA163).**
- **Lecture du paramètre.** PHP ne garde que la dernière valeur de `label=1&label=2`. `TaskReadController` lit donc `HeaderUtils::parseQuery($request->server->getString('QUERY_STRING'), true)['label']`, qui garde toutes les valeurs (essai 4). La forme `label[]=…` arrive en tableau dans `query->all()` : elle est refusée en 422.
- **Contrôle de forme.** `TaskListQuery` reçoit `label`. Un `Callback` exige que chaque valeur respecte `^[1-9][0-9]{0,9}$`, puis il retire les doublons et limite à 5 valeurs distinctes.
- **Contrôle de propriété.** Le contrôleur compte ensuite les étiquettes du compte parmi ces identifiants. Si le compte est inférieur, la réponse est 422 `label` « Étiquette inconnue. ». Le texte est le même que pour une valeur vide ou non numérique (CA161).
- **Requête.** `TaskRepository` construit les mêmes conditions pour la page et pour le total. Il ajoute une condition `:labelN MEMBER OF t.labels` par étiquette, ce qui donne un `EXISTS` sur la clé primaire de `task_label` (essai 5). Il n'y a ni jointure ni `GROUP BY` : aucune tâche n'apparaît deux fois, `COUNT` reste simple et le tri reste `id DESC` (CA159, CA160).
- **Sans N+1.** `findPageByOwner` lit d'abord les 20 `id` de la page, avec `LIMIT`. Puis il lit `SELECT t, l FROM Task t LEFT JOIN t.labels l WHERE t.id IN (:ids)`. Il y a 3 requêtes par page, total compris, quel que soit le nombre d'étiquettes. `findAllByOwner` (export) joint directement. Le paramètre `array $labelIds = []` est ajouté en dernier : les appels existants ne changent pas.

**Isolement (CA165, CA166).** Toute requête d'étiquette filtre sur le propriétaire du jeton (`#[CurrentUser]`), et rien dans la requête ne désigne un compte. `taskCount` compte les liens de l'étiquette. Ces liens n'existent qu'entre tâches et étiquettes du même compte : la propriété est vérifiée avant chaque liaison.

**Interface**
- **Écran « Étiquettes ».** Adresse `/etiquettes` : route ajoutée à la liste fermée de `WebAppController`, route `labels` réservée dans `router.ts`, lien « Étiquettes » dans `Header.tsx`. La page `assets/pages/Labels.tsx` contient :
  - la liste avec « n tâche(s) » ;
  - un formulaire de création : bouton inactif pendant l'envoi, saisie conservée, 409 et 422 affichés près du champ ;
  - le renommage dans la ligne : Échap ou « Annuler » rétablit le nom, et le focus revient sur « Renommer » ;
  - la suppression par `ConfirmDialog`, avec ce texte : « Supprimer l'étiquette « X » ? Elle est attachée à N tâches, qui seront conservées sans cette étiquette. » ;
  - « Étiquette introuvable » en cas de 404, puis la liste est relue ;
  - le texte d'aide de la question 10 et le message « Vous n'avez encore aucune étiquette. ».
- **Formulaire de tâche.** Nouveau composant `LabelPicker.tsx`, utilisé par `TaskEditor.tsx` et chargé par `TaskForm.tsx` : un `fieldset`, une légende « Étiquettes (10 au plus) », des cases à cocher, et l'erreur `labelIds` reliée au groupe. Au-delà de 10 cases, le texte de l'API s'affiche et rien n'est envoyé. Sans étiquette, un lien mène à `/etiquettes`. **Si la liste des étiquettes n'a pas pu être chargée, `labelIds` n'est pas envoyé**, ce qui évite de détacher en silence.
- **Liste des tâches.** `router.ts` lit `label` répété : identifiants valides, sans doublon, 5 au plus. `tasksPath(status, labels, page)` remet la page à 1. `LabelFilter.tsx` propose :
  - des cases à cocher, dont celles non cochées deviennent inactives à partir de 5 ;
  - les filtres actifs, chacun avec un bouton « Retirer » ;
  - le nombre de résultats dans une zone `role="status"`.

  Sans étiquette, un lien vers l'écran remplace le filtre. `TaskRow.tsx` affiche les noms en texte (`<ul>`, `overflow-wrap: anywhere`). Il y a deux messages vides, qui reprennent le second appel sans filtre de l'ADR 004 : « aucune tâche » et « aucune tâche avec cette étiquette » ou « ces étiquettes ». Une 422 sur `label` (CA175) se traite ainsi : la liste des étiquettes est relue, les identifiants disparus sont retirés de l'adresse en la remplaçant, puis « Cette étiquette n'existe plus. » s'affiche. Ce traitement passe avant le retour à la page 1.
- **Compte et page.** `Account.tsx` cite les étiquettes dans l'export et dans ce qui est effacé (CA181). `PersonalData.tsx` reprend les listes du registre et le texte d'aide.

**Export et registre (CA179, CA182, CA183).**
- **Export.** Le corps devient `{"exportedAt", "account", "labels": [{id, name}], "tasks": [TaskView avec labels]}`. Toutes les étiquettes y figurent, même celles qui ne sont attachées à aucune tâche.
- **Registre.** Pas de nouvelle ligne : on évite ainsi d'ajouter des « À compléter ». Dans la ligne « Tâches », la colonne « Données » mentionne les étiquettes, et la ligne « Export » aussi.
- **Listes du registre.** Une puce s'ajoute aux « Données traitées » : « Nom de chaque étiquette, saisi librement, et ses liens avec les tâches. ». Une puce s'ajoute aux « Durées de conservation » : « Étiquettes : conservées jusqu'à leur suppression par l'utilisateur ou la suppression du compte, sans copie (ni journal binaire, ni sauvegarde). ». La puce de suppression du compte cite aussi les étiquettes.

**Journaux (CA184).** Rien de nouveau n'est écrit. Les 409 et 422 sont des réponses. Une 500 ne garde que la classe et la ligne (ADR 005), et le message 1062 qui contient `name_key` n'est jamais écrit.

## 4. Alternatives écartées

- **Collation `ai_ci` sur `name`** : voir plus haut. La règle serait implicite, plus large que demandé, et dépendrait du serveur.
- **Clé en SHA-256** : l'index serait plus court, mais on perdrait le tri par la clé et la lisibilité en base.
- **Vérifier le doublon avant d'insérer** : la fenêtre de concurrence resterait ouverte ; l'index suffit.
- **`symfony/lock` ou verrou applicatif pour les 50** : un paquet de plus, alors qu'un verrou de ligne MySQL suffit.
- **Filtre par `JOIN … GROUP BY … HAVING COUNT = n`** : le total devient une sous-requête, et les doublons sont à surveiller.
- **`Doctrine\ORM\Tools\Pagination\Paginator`** : deux requêtes masquées, et l'ordre de la jointure est moins clair que deux requêtes explicites.
- **Routes `POST|DELETE /api/tasks/{id}/labels/{labelId}`** : écartées par la question 6.
- **Lien de la table de liaison en entité** : de la plomberie sans attribut propre.
- **Infection (tests de mutation automatiques)** : un paquet. Une liste de mutations faites à la main suffit à cette taille (section 5).

## 5. Conséquences

- **Avantages** : aucun paquet, deux tables, un service de normalisation testé sans base, et un filtre en 3 requêtes. Les plafonds tiennent sous concurrence.
- **Limites** :
  - le retrait de `\p{Mn}` confond aussi, dans certaines écritures (devanagari, arabe), deux noms qui ne diffèrent que par un signe combinant. « ☀️ » et « ☀ » ont la même clé ;
  - sans jeton, `/api/labels/abc` donne 404 et non 401, car la route n'existe pas. C'est déjà le cas pour `/api/tasks/abc` (essai 9) ;
  - le compte de tâches dans la confirmation de suppression vient de la dernière lecture de la liste ;
  - la garantie de concurrence pour 50 et pour 10 est prouvée par un essai, pas par PHPUnit : un seul processus ne peut pas faire deux requêtes simultanées ;
  - `down()` échoue sur la base de développement, faute de `DROP`.
- **Risque** : une transaction qui lit la base sans verrou avant `lockForUpdate()` fige sa photo de la base, et le comptage ne voit alors pas les créations validées entre-temps. Le verrou doit rester la première instruction (relecture).

**Mutations à faire à la main** (l'auteur de la tâche applique chacune, constate l'échec d'un test, annule, et note le résultat) :
- M1 : retirer la condition sur le propriétaire dans `findOwnedByIds`. Attendu : échec de CA154 et CA166.
- M2 : retirer cette condition dans le `DELETE` d'étiquette. Attendu : échec de CA165.
- M3 : retirer le pliage de casse ou le retrait des accents. Attendu : échec de CA137.
- M4 : passer de `>= 50` à `> 50`. Attendu : échec de CA139.
- M5 : plafond de 10 transformé en `< 10`, ou doublons non retirés. Attendu : échec de CA151 et CA152.
- M6 : remplacer `MEMBER OF` par `IN`, ce qui donne un OU. Attendu : échec de CA158.
- M7 : retirer le filtre d'étiquettes du total. Attendu : échec de CA157.
- M8 : `replaceLabels()` sans `clear()`. Attendu : échec de CA148.
- M9 : ne plus trier dans `TaskView`. Attendu : échec de CA147.
- M10 : retirer `ON DELETE CASCADE` de `task_label.task_id`. Attendu : échec de CA180.
- M11 : retirer l'étiquette de l'export. Attendu : échec de CA179.
- M12 : retirer `trim` ou la réduction des espaces. Attendu : échec de CA135.
- M13 : accepter `\t`. Attendu : échec de CA135.

**À vérifier par un essai.** Aucun n'est fait à la date de cet ADR.

| N° | Affirmation | Commande | Résultat attendu |
|---|---|---|---|
| 1 | `intl` et le pliage de casse | `php -r "var_dump(mb_convert_case('TRAVAIL Straße', MB_CASE_FOLD, 'UTF-8'), Normalizer::normalize('Café', Normalizer::FORM_D) !== false, preg_match('/\p{Mn}/u', \"\u{FE0F}\"));"` | `"travail strasse"`, `true`, `1` **Confirmé** le 2026-12-18 : `travail strasse` ; `intl` chargé ; « Café » et « cafe » ont la même clé, « ☀️ » et « ☀ » aussi (limite connue) |
| 2 | Comptage en graphèmes dans Symfony 7.4 | `php -r "require 'vendor/autoload.php'; var_dump(defined('Symfony\Component\Validator\Constraints\Length::COUNT_GRAPHEMES'), grapheme_strlen('👨‍👩‍👧'));"` | `true`, `1` **Confirmé** : `Length::COUNT_GRAPHEMES` existe ; `grapheme_strlen` vaut 1 pour une famille emoji et pour « é » |
| 3 | Collation de colonne acceptée par Doctrine | `php bin/console doctrine:schema:validate --env=test` après la tâche 1 | Mapping et base synchronisés **Confirmé** : `schema:validate --env=test` synchronisé |
| 4 | Paramètre `label` répété lu en entier | `php -r "require 'vendor/autoload.php'; var_dump(Symfony\Component\HttpFoundation\HeaderUtils::parseQuery('label=1&label=2&page=1', true));"`, puis le test fonctionnel de la tâche 4, et `curl.exe` sur `php -S` | `label` vaut `['1','2']` ; même résultat par `KernelBrowser` et par `php -S` **Confirmé** : `parseQuery(…, true)` garde `label` = [1, 2] ; vérifié aussi par `KernelBrowser` (`TaskLabelTest`) et par `php -S` avec `curl.exe` (total 2) |
| 5 | `MEMBER OF` donne un `EXISTS` indexé | `getSQL()` de la requête dans `TaskRepositoryTest`, puis `EXPLAIN` sur `pilote_test` | `EXISTS` sur `task_label`, clé `PRIMARY` **Confirmé** : un `EXISTS` par étiquette, `EXPLAIN` en `eq_ref` sur la clé primaire de `task_label` |
| 6 | `clear()` puis ajouts efface tout puis insère | Test de la tâche 4 : remplacer {A, B} par {B, C}, puis relire la base | Liens {B, C} exactement **Confirmé** : {A, B} remplacé par {B, C} donne exactement {B, C} (`TaskRepositoryTest`, `TaskLabelTest`) |
| 7 | Création simultanée (CA139, CA146) | Script PowerShell (`Start-Job`, 20 `curl.exe` simultanés) : même nom ; puis, à 49 étiquettes, 10 noms différents | Un seul 201 ; les autres 409, aucun 500 ; 50 étiquettes au final **Confirmé** le 2026-12-18 (4 serveurs `php -S` sur `pilote_test`) : 20 créations du même nom donnent un 201 et 19 409, aucun 500 ; à 49 étiquettes, 10 noms différents donnent un 201 et 9 409, 50 au final |
| 8 | Remplacement simultané sur une tâche | 10 `PATCH` simultanés de 10 étiquettes chacun, ensembles différents | Tous en 200, aucun 500 ; la tâche porte exactement l'un des ensembles **Confirmé** : 5 manches de 10 `PATCH` simultanés, toutes en 200, aucun 500 ; la tâche porte exactement un des ensembles (10 liens) |
| 9 | Ordre 401 / 404 | `curl.exe -i -X PATCH http://127.0.0.1:8000/api/labels/abc` sans jeton, puis `/api/tasks/abc` | Même code pour les deux (404 attendu) **Confirmé** : sans jeton, `PATCH` et `DELETE` sur `/api/labels/abc` et `/api/tasks/abc` donnent 404 ; sur `/api/labels/1` et `/api/labels`, 401 |
| 10 | Migration sans perte et réversible | `--env=test` : `doctrine:migrations:migrate prev`, insertion d'un compte et d'une tâche en SQL, `migrate`, `migrate prev`, `migrate` | Lignes intactes ; `labels` vide ; aller-retour sans erreur ; essai 3 vert **Confirmé** : `migrate`, `migrate prev`, `migrate` sur `pilote_test`, comptes inchangés (1, 1, 0) |

## 6. Tâches

Un agent à la fois, dans cet ordre, après l'accord de la cliente. Chaque tâche backend finit avec `php bin/phpunit` et `php bin/console lint:container` au vert, chaque tâche frontend avec `npm run build` au vert. Aucun fichier n'est modifié par deux tâches.

| N° | Rôle | Fichiers | CA | Critère de fin |
|---|---|---|---|---|
| 1 | database-engineer | `src/Entity/Label.php` (nouveau), `src/Entity/Task.php`, `src/Repository/LabelRepository.php` (nouveau), `src/Repository/TaskRepository.php`, `src/Repository/UserRepository.php`, `migrations/Version20261218*.php` | Base de 132, 143, 155 à 160, 180 | Schéma de la section 3 ; SQL de la migration relu ; méthodes `findOwnedByIds`, `countOwnedAmong`, `countByOwner`, `findRowsByOwner` (avec `taskCount`), `findRowByIdAndOwner`, `deleteByIdAndOwner`, `lockForUpdate` ; signatures existantes compatibles ; essais 3, 5 (SQL) et 10 notés |
| 2 | qa-engineer | `tests/Functional/TaskRepositoryTest.php`, `tests/Functional/LabelRepositoryTest.php` (nouveau) | Base de 132, 143, 156 à 160, 180 | Filtre ET, total et pages filtrés, aucun doublon ; après `clear()`, collections `isInitialized()` sans accès (pas de N+1) ; tri et `taskCount` ; isolement entre deux comptes ; cascades (étiquette, tâche, compte) |
| 3 | backend-developer | `src/Service/LabelNameNormalizer.php`, `src/Dto/{LabelInput,LabelView}.php`, `src/Service/LabelManager.php`, `src/Exception/{LabelAlreadyExistsException,LabelLimitReachedException}.php`, `src/Controller/LabelController.php`, `src/Http/ProblemResponse.php`, `tests/Unit/Service/LabelNameNormalizerTest.php`, `tests/Functional/LabelApiTest.php` | 131 à 146, 164 à 166 | Chaque CA testé, dont 1 et 30 graphèmes, 31 refusé, emoji, `<b>`, contrôles, 50 puis 51 puis suppression puis création ; autrui = inexistant (code, corps, en-têtes) ; 401 pour chaque cas de CA6 ; essais 1 et 2 ; mutations M1 à M4, M12, M13 |
| 4 | backend-developer | `src/Dto/{TaskView,TaskInput,TaskListQuery}.php`, `src/Service/{TaskInputReader,TaskManager}.php`, `src/Controller/{TaskReadController,TaskWriteController}.php`, `src/Exception/UnknownLabelException.php`, `tests/Functional/{TaskLabelTest,TaskReadTest,TaskWriteTest,TaskJourneyTest}.php` | 147 à 165 | `labels` dans toutes les réponses ; 422 identiques (inexistante, supprimée, autrui) et tâche relue inchangée ; `label[]` refusé ; essais 4 et 6 ; mutations M5 à M9 |
| 5 | backend-developer | `src/Controller/AccountExportController.php`, `tests/Functional/{AccountExportTest,AccountDeletionTest,LogPrivacyTest}.php` | 166, 179, 180, 184 | Export avec étiquettes inutilisées, `labels: []` sans étiquette ; aucune ligne de `label` ni de `task_label` après la suppression du compte ; réinscription sans étiquette ; nom repère absent de `var/log/test.log` après des 409, 422, 404 et une 500 simulée ; mutations M10 et M11 |
| 6 | documentation-agent | `docs/registre-traitements.md` | 183 | Ligne « Tâches », ligne « Export » et puces de la section 3 ; aucun nouveau « À compléter » |
| 7 | backend-developer | `src/Controller/WebAppController.php`, `tests/Functional/WebAppTest.php` | 167 | `/etiquettes` en 200 avec les quatre en-têtes |
| 8 | frontend-developer | `assets/types.ts`, `assets/api.ts`, `assets/router.ts` | 150, 158, 173 | Types `Label` et `LabelSummary`, `Task.labels`, `TaskInput.labelIds` ; appels `listLabels`, `createLabel`, `renameLabel`, `deleteLabel` ; 409 lu comme `invalid` ; `label` répété ; types au vert |
| 9 | frontend-developer | `assets/pages/Labels.tsx` (nouveau), `assets/components/Header.tsx`, `assets/App.tsx`, `assets/styles.css` | 167 à 170, 176 à 178 | Écran complet ; styles des étiquettes, du filtre et du sélecteur écrits ici pour les tâches 10 et 11 ; 360 px sans défilement horizontal |
| 10 | frontend-developer | `assets/components/LabelPicker.tsx` (nouveau), `assets/components/TaskEditor.tsx`, `assets/pages/TaskForm.tsx` | 171 | Cases cochées en modification ; sélection gardée après une erreur ; `labelIds` non envoyé si la liste n'a pas été chargée |
| 11 | frontend-developer | `assets/components/LabelFilter.tsx` (nouveau), `assets/components/TaskRow.tsx`, `assets/pages/TaskList.tsx` | 172 à 175 | Filtre combiné au statut, retour à la page 1, deux messages vides distincts, cas CA175, nombre annoncé |
| 12 | frontend-developer | `assets/pages/Account.tsx`, `assets/pages/PersonalData.tsx` | 181, 182 | Listes copiées du registre (tâche 6) ; texte d'aide de la question 10 |
| 13 | qa-engineer | `tests/web/support.ts`, `tests/web/etiquettes.spec.ts` (nouveau), `tests/web/taches.spec.ts`, `tests/web/accessibilite.spec.ts`, `tests/web/donnees-personnelles.spec.ts`, `tests/web/compte-export.spec.ts`, `tests/web/parcours-reel.spec.ts` | 167 à 179, 181 à 183 | API simulée pour `/api/labels` ; écran ajouté aux écrans connectés ; 10 étiquettes de 30 caractères sans espace à 360 px ; comparaison page et registre au vert ; parcours réel avec une étiquette ; essais 7, 8 et 9 lancés par script hors du dépôt et notés |
| 14 | documentation-agent | `README.md`, `CHANGELOG.md` | - | Routes, codes 409, champ `labels`, paramètre `label` répété, `labelIds`, plafonds, écran `/etiquettes` et limites de la section 5 |

Après la tâche 5, puis après la tâche 12 : relecture par code-reviewer et security-engineer, sans écriture. La seconde relecture vérifie surtout l'isolement, le verrou en première instruction et l'absence de nom dans les journaux. Un défaut trouvé revient à l'auteur du fichier. Les tests web et PHPUnit ne tournent pas en même temps.
