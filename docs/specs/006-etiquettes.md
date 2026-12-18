# 006 - Étiquettes

Statut : proposée, en attente de validation par la cliente. Les réponses aux questions de la section 5 ne sont pas encore données.

La numérotation continue après la spécification 005 (dernière story S23, dernier critère CA130).

## 1. Contexte

Aujourd'hui, un utilisateur ne peut classer ses tâches que par statut. La cliente veut que chaque utilisateur crée ses propres étiquettes (par exemple « travail », « maison »), les attache à ses tâches et filtre sa liste par étiquette, dans l'API comme dans l'interface web. Les étiquettes sont du texte saisi par la personne : ce sont des données personnelles, donc l'export, la page « Données personnelles », le registre et la suppression de compte (specs 003 et 005) doivent les couvrir. L'application n'est pas hébergée et ne le sera pas pour le moment : cette spécification ne demande rien sur la production.

## 2. Stories

- **S24** - En tant qu'utilisateur connecté, je veux créer, renommer et supprimer mes étiquettes afin de les adapter à ma façon de travailler.
- **S25** - En tant qu'utilisateur connecté, je veux attacher et détacher des étiquettes sur mes tâches afin de les classer.
- **S26** - En tant qu'utilisateur connecté, je veux filtrer la liste de mes tâches par étiquette, en plus du filtre de statut, afin de retrouver vite un groupe de tâches.
- **S27** - En tant qu'utilisateur, je veux que mes étiquettes restent invisibles pour les autres comptes, et inutilisables par eux, afin de protéger ma vie privée.
- **S28** - En tant qu'utilisateur, je veux gérer, attacher et filtrer mes étiquettes depuis l'interface web, au clavier comme sur téléphone, afin de ne pas avoir besoin d'outil technique.
- **S29** - En tant qu'utilisateur, je veux retrouver mes étiquettes dans l'export, l'information sur mes données et la suppression de mon compte afin que mes droits sur mes données s'appliquent aussi à elles.

## 3. Critères d'acceptation

Hypothèses retenues (voir section 5) : une étiquette a seulement un nom (pas de couleur) ; nom de 1 à 30 caractères ; doublon refusé sans tenir compte de la casse ni des accents ; 50 étiquettes au plus par compte et 10 au plus par tâche ; filtre sur une ou plusieurs étiquettes, toutes exigées (ET), 5 au plus ; supprimer une étiquette la détache des tâches sans les supprimer ; aucune limite de débit propre aux étiquettes.

Les routes, champs et noms exacts relèvent de l'ADR. Les critères décrivent le comportement attendu avec les noms suivants, pour pouvoir écrire des tests : `GET` et `POST /api/labels`, `PATCH` et `DELETE /api/labels/{id}` ; chaque tâche porte un champ `labels` (liste de `{id, name}`) ; la création et la modification d'une tâche acceptent `labelIds` (liste d'identifiants) ; la liste des tâches accepte le paramètre `label`.

Les règles générales de l'API restent celles du README : corps JSON en UTF-8, erreurs `application/problem+json` sans trace, `422` avec `violations`. Les comptes et noms des exemples sont fictifs.

**Création, liste, renommage, suppression (S24)**
- CA131. Étant donné un utilisateur connecté, quand il crée une étiquette avec un nom valide, alors la réponse est `201` avec l'en-tête `Location`, l'étiquette est enregistrée à son nom et renvoyée avec son identifiant et son nom.
- CA132. Étant donné un utilisateur ayant des étiquettes, quand il demande la liste, alors il reçoit uniquement les siennes, par ordre alphabétique sans tenir compte de la casse, chacune avec son nombre de tâches (`taskCount`), sans pagination.
- CA133. Étant donné un utilisateur sans étiquette, quand il demande la liste, alors il reçoit `200` et une liste vide, pas une erreur.
- CA134. Étant donné un nom vide, composé seulement d'espaces, ou de plus de 30 caractères, quand l'utilisateur crée une étiquette, alors la création est refusée en `422` avec le champ `name` en erreur. Un nom de 1 caractère et un nom de 30 caractères sont acceptés.
- CA135. Étant donné un nom absent, `null`, d'un type autre que texte, ou contenant un retour à la ligne, une tabulation ou un autre caractère de contrôle, quand l'utilisateur crée ou renomme une étiquette, alors la demande est refusée en `422` avec `name` en erreur. Les espaces au début et à la fin sont retirés avant contrôle et avant enregistrement ; plusieurs espaces de suite à l'intérieur deviennent un seul.
- CA136. Étant donné un nom avec des accents, un emoji ou du HTML (par exemple `Été ☀️` ou `<b>x</b>`), quand l'étiquette est créée, alors le nom est enregistré et renvoyé tel quel (casse saisie conservée). La longueur se compte en caractères visibles : un emoji compte pour un caractère, pas pour ses octets.
- CA137. Étant donné une étiquette « Travail » du même compte, quand l'utilisateur crée « travail », « TRAVAIL » ou « Travail » précédé d'espaces, ou, avec une étiquette « Café », « cafe » (question 2), alors la création est refusée en `409` avec un message qui dit que cette étiquette existe déjà, et rien n'est créé.
- CA138. Étant donné deux comptes différents, quand chacun crée une étiquette « Travail », alors les deux créations réussissent ; un compte ne peut pas savoir que l'autre a ce nom.
- CA139. Étant donné un compte qui a déjà 50 étiquettes, quand il en crée une 51e, alors la création est refusée en `409` avec un message qui dit que le maximum est atteint ; après suppression d'une étiquette, il peut en créer une nouvelle.
- CA140. Étant donné une de ses étiquettes attachée à des tâches, quand l'utilisateur la renomme avec un nom valide, alors la réponse est `200` avec le nouveau nom, l'identifiant ne change pas et les tâches restent attachées sous le nouveau nom.
- CA141. Étant donné deux de ses étiquettes « Travail » et « Maison », quand il renomme « Maison » en « travail », alors c'est refusé en `409` et rien ne change. Renommer « Travail » en « TRAVAIL » (même étiquette, casse seule) ou avec son nom actuel réussit.
- CA142. Étant donné un nom invalide (mêmes règles que CA134 et CA135), quand il renomme une étiquette, alors la demande est refusée en `422` et l'étiquette reste inchangée.
- CA143. Étant donné une de ses étiquettes attachée à des tâches, quand il la supprime, alors la réponse est `204`, l'étiquette n'est plus dans sa liste, les tâches existent toujours avec toutes leurs autres données et n'ont plus cette étiquette.
- CA144. Étant donné une étiquette inexistante, déjà supprimée ou dont l'identifiant n'est pas un nombre, quand l'utilisateur la renomme ou la supprime, alors il reçoit `404` et rien n'est modifié.
- CA145. Étant donné un corps JSON illisible ou qui n'est pas un objet, ou une requête avec corps sans `Content-Type: application/json`, quand l'utilisateur crée ou renomme une étiquette, alors il reçoit `400` ou `415` comme pour les tâches.
- CA146. Étant donné deux demandes simultanées de création du même nom dans le même compte, quand elles arrivent ensemble, alors une seule réussit, l'autre reçoit `409`, jamais `500`, et il n'existe qu'une étiquette de ce nom.

**Attacher et détacher (S25)**
- CA147. Étant donné des étiquettes à lui, quand l'utilisateur crée une tâche avec `labelIds`, alors elle est créée avec ces étiquettes et la réponse les liste dans `labels`, par ordre alphabétique.
- CA148. Étant donné une tâche à lui, quand il la modifie avec `labelIds`, alors la liste envoyée remplace entièrement les étiquettes de la tâche (celles qui manquent sont détachées, les nouvelles sont attachées). Quand `labelIds` est absent, les étiquettes de la tâche ne changent pas ; les autres champs restent régis par CA14.
- CA149. Étant donné une tâche étiquetée, quand il envoie `labelIds` vide, alors toutes ses étiquettes sont détachées, la tâche et ses étiquettes (qui restent dans sa liste) existent toujours.
- CA150. Étant donné n'importe quelle réponse qui renvoie une tâche (création, consultation, modification, liste), quand elle est lue, alors elle contient `labels`, avec une liste vide pour une tâche sans étiquette. Les champs existants ne changent pas.
- CA151. Étant donné un identifiant présent deux fois dans `labelIds`, quand l'utilisateur envoie la tâche, alors l'étiquette n'est attachée qu'une fois, sans erreur.
- CA152. Étant donné plus de 10 étiquettes distinctes pour une même tâche, quand il crée ou modifie la tâche, alors c'est refusé en `422` avec `labelIds` en erreur, et la tâche reste inchangée (rien n'est enregistré, pas même les autres champs).
- CA153. Étant donné `labelIds` qui n'est pas une liste, ou qui contient autre chose que des entiers positifs (texte, `null`, nombre décimal), quand il crée ou modifie la tâche, alors c'est refusé en `422` avec `labelIds` en erreur, sans rien enregistrer.
- CA154. Étant donné un identifiant d'étiquette inexistant, supprimé entre-temps, ou appartenant à un autre compte, quand l'utilisateur crée ou modifie une tâche avec cet identifiant, alors la réponse est `422` avec `labelIds` en erreur, identique dans les trois cas, et rien n'est enregistré (ni tâche créée, ni autre champ modifié).
- CA155. Étant donné une base contenant déjà des comptes et des tâches, quand la fonction est installée, alors aucun compte ni aucune tâche n'est perdu ou modifié, les tâches existantes ont `labels` vide, et un client qui n'envoie jamais `labelIds` continue à fonctionner comme avant.
- CA156. Étant donné une tâche étiquetée, quand l'utilisateur supprime la tâche (CA17), alors ses étiquettes restent dans sa liste, avec un `taskCount` diminué d'une unité.

**Filtre de la liste (S26)**
- CA157. Étant donné des tâches avec des étiquettes variées, quand l'utilisateur liste avec `label=<id>`, alors seules ses tâches portant cette étiquette sont renvoyées, et `total` compte les tâches filtrées.
- CA158. Étant donné plusieurs paramètres `label` (par exemple `label=1&label=2`), quand il liste, alors seules les tâches portant toutes ces étiquettes sont renvoyées (ET, question 4). Plus de 5 étiquettes distinctes donnent `422`. Répéter le même identifiant équivaut à l'indiquer une fois.
- CA159. Étant donné `label` combiné à `status` et à `page`, quand il liste, alors les deux filtres s'appliquent ensemble, la pagination (20 par page) porte sur le résultat filtré, `total` est celui du résultat filtré, et une page au-delà de la dernière renvoie `items` vide avec le vrai `total` (CA19, CA20).
- CA160. Étant donné une tâche portant plusieurs étiquettes, quand le filtre en retient plusieurs, alors elle apparaît une seule fois, et l'ordre reste du plus récent au plus ancien (CA9).
- CA161. Étant donné une valeur de `label` vide, non numérique, inexistante ou appartenant à un autre compte, quand l'utilisateur liste, alors la réponse est `422` avec `label` en erreur, identique dans tous ces cas (comme CA12 pour un statut inconnu).
- CA162. Étant donné une étiquette à lui sans aucune tâche, quand il filtre dessus, alors la réponse est `200` avec `items` vide et `total` à 0.
- CA163. Étant donné aucun paramètre `label`, quand il liste, alors le comportement de CA9 à CA13, CA19 et CA20 est inchangé.

**Accès et isolement (S27)**
- CA164. Étant donné un utilisateur non connecté, ou dont le jeton est absent, inconnu, mal formé, expiré ou fermé, quand il appelle une route d'étiquettes, envoie `labelIds` ou filtre par `label`, alors il reçoit `401` comme en CA6, avant toute autre erreur (`404`, `409`, `422`), sans donnée.
- CA165. Étant donné l'étiquette d'un autre compte, quand l'utilisateur la renomme ou la supprime, alors la réponse (code, corps et en-têtes) est identique à celle d'une étiquette inexistante (CA22, CA16, CA18), et l'étiquette de l'autre compte reste intacte.
- CA166. Étant donné deux comptes qui ont des étiquettes, quand l'un liste ses étiquettes, ses tâches, son export ou ses compteurs, alors rien de l'autre n'apparaît : ni nom, ni identifiant, ni nombre. Aucun message d'erreur ne révèle le nom ou l'existence d'une étiquette d'autrui. Le compte visé est toujours celui du jeton.

**Interface web (S28)**
- CA167. Étant donné un utilisateur connecté, quand il ouvre l'écran « Étiquettes », atteignable depuis la navigation, alors il voit ses étiquettes avec leur nombre de tâches ; un visiteur non connecté est dirigé vers la connexion (CA54) ; un utilisateur sans étiquette voit un message « vous n'avez encore aucune étiquette » avec le formulaire de création.
- CA168. Étant donné le formulaire de création, quand le nom est invalide, en doublon (`409`) ou le maximum atteint, alors le message de l'API s'affiche près du champ (CA53, CA83), la saisie est conservée, rien n'est créé, et le bouton est inactif pendant l'envoi pour éviter un doublon (CA68). Une création réussie ajoute l'étiquette à la liste sans recharger la page.
- CA169. Étant donné une étiquette, quand l'utilisateur la renomme depuis l'écran, alors les mêmes règles et messages s'appliquent, l'annulation rétablit l'ancien nom, et tout se fait au clavier.
- CA170. Étant donné une étiquette, quand l'utilisateur demande sa suppression, alors une confirmation mentionne le nom et le nombre de tâches concernées, précise que ces tâches sont conservées sans l'étiquette, et rien n'est supprimé tant qu'il n'a pas confirmé ; annuler ou Échap ne supprime rien et le focus revient sur le bouton d'origine (CA69, CA84).
- CA171. Étant donné le formulaire de création ou de modification d'une tâche, quand il s'affiche, alors les étiquettes du compte sont proposées dans un groupe de choix multiple avec une légende visible, les étiquettes déjà attachées sont cochées, une erreur de `labelIds` s'affiche près du groupe, et la sélection est conservée après une erreur. Sans étiquette, un message renvoie vers l'écran « Étiquettes ». Le maximum de 10 par tâche est dit avant l'envoi.
- CA172. Étant donné la liste des tâches, quand elle s'affiche, alors chaque tâche montre ses étiquettes en texte (jamais par une couleur seule), le texte long passe à la ligne sans élargir la page, et le nom s'affiche tel quel : HTML non interprété (CA82), emoji et accents corrects.
- CA173. Étant donné la liste, quand l'utilisateur choisit une ou plusieurs étiquettes comme filtre, alors seules les tâches correspondantes s'affichent, le filtre est combiné avec le filtre de statut, la pagination repart de la page 1 (CA60), le filtre actif est visible avec un moyen de le retirer, et le nombre de résultats est annoncé aux lecteurs d'écran.
- CA174. Étant donné un utilisateur sans aucune tâche (CA62), et un utilisateur dont le filtre par étiquette ne donne aucun résultat alors qu'il a des tâches, quand la liste s'affiche, alors deux messages distincts s'affichent, le second disant « aucune tâche avec cette étiquette » (ou « ces étiquettes ») avec un moyen de retirer le filtre. Un utilisateur sans étiquette ne voit pas de filtre vide inutilisable, mais un renvoi vers l'écran « Étiquettes ».
- CA175. Étant donné un filtre portant sur une étiquette supprimée entre-temps (autre onglet ou autre appareil), quand la liste est demandée (`422`), alors un message « cette étiquette n'existe plus » s'affiche, le filtre concerné est retiré, et la liste est rafraîchie. La modification d'un nom ailleurs est visible au prochain affichage.
- CA176. Étant donné une étiquette introuvable à la modification ou à la suppression (`404`), quand l'utilisateur agit, alors « étiquette introuvable » s'affiche sans dire pourquoi, et la liste est rafraîchie (CA71). Les autres échecs suivent CA55, CA77 à CA81 (session expirée, chargement, réseau, 429, 500 sans détail technique ; saisie conservée).
- CA177. Étant donné un utilisateur qui n'utilise que le clavier et un lecteur d'écran, quand il parcourt l'écran « Étiquettes », le formulaire de tâche et le filtre, alors tout est faisable au clavier, le focus est visible, chaque champ a une étiquette associée, chaque erreur est rattachée à son champ et annoncée, et le nom de chaque étiquette est lu avec son état (cochée, filtre actif).
- CA178. Étant donné un écran d'environ 360 px de large, quand l'utilisateur utilise l'écran « Étiquettes », le formulaire de tâche, le filtre et la liste avec 10 étiquettes de 30 caractères sans espace sur une tâche, alors il n'y a pas de défilement horizontal, les zones à toucher sont assez grandes et rien n'est coupé de façon à rendre un nom illisible (CA85).

**Données personnelles (S29)**
- CA179. Étant donné un utilisateur qui a des étiquettes, quand il exporte ses données (CA95), alors le fichier contient la liste de toutes ses étiquettes, y compris celles qui ne sont attachées à aucune tâche, et chaque tâche exportée porte ses étiquettes. Sans étiquette, la liste est vide et le fichier reste valide ; rien d'un autre compte n'apparaît, et CA96 à CA103 restent vrais (UTF-8, emoji et accents conservés, pas de jeton).
- CA180. Étant donné un compte avec des étiquettes et des tâches étiquetées, quand le compte est supprimé (CA37, CA38), alors ses étiquettes et leurs liens avec les tâches disparaissent de la base avec le compte, sans reste, et une nouvelle inscription avec la même adresse repart sans étiquette (CA47, CA104).
- CA181. Étant donné l'écran de suppression de compte (CA73), quand il s'affiche, alors il cite les étiquettes parmi ce qui est effacé.
- CA182. Étant donné la page « Données personnelles », quand on la lit, alors les étiquettes figurent parmi les données traitées (noms saisis par l'utilisateur, texte libre), avec leur durée de conservation : jusqu'à suppression par l'utilisateur ou suppression du compte, sans copie (journal binaire désactivé, aucune sauvegarde). Aucun « À compléter » nouveau n'est ajouté pour une valeur que la cliente n'a pas à fournir (CA90, CA106).
- CA183. Étant donné `docs/registre-traitements.md`, quand on le lit, alors le traitement « tâches » (ou une ligne « étiquettes ») les mentionne avec finalité, données, destinataires, durée et mesures ; les listes « Données traitées » et « Durées de conservation » du registre et de la page sont identiques, et le test qui les compare passe (CA93, CA130).
- CA184. Étant donné des demandes qui échouent (`409`, `422`, `404`, `500`) avec un nom d'étiquette, quand on lit les journaux, alors aucune ligne ne contient le nom saisi (CA119) ; la fonction ne pose aucun cookie et ne charge aucune ressource tierce (CA118).

## 4. Hors périmètre

- Couleur, icône, description, hiérarchie ou ordre manuel des étiquettes.
- Étiquettes prédéfinies ou partagées entre comptes, partage, rôles.
- Fusion de deux étiquettes, étiquetage de plusieurs tâches à la fois, import d'étiquettes.
- Filtre « tâches sans étiquette », filtre OU, recherche texte par étiquette, tri par étiquette.
- Annulation d'une suppression d'étiquette.
- Création d'une étiquette depuis le formulaire de tâche (question 9).
- Toute exigence de production, d'hébergement, de HTTPS ou de planification : le lot 2 de la spécification 005 reste tel quel et rien n'est ajouté ici.
- Choix techniques (modèle de données, routes exactes, index) : relèvent de l'ADR.
- Mise à jour du README (routes, écrans) : à faire avec la réalisation, pas dans cette spécification.

## 5. Questions ouvertes

Chaque question donne l'hypothèse de travail, puis la recommandation.

1. **Forme du nom.** Hypothèse : 1 à 30 caractères après retrait des espaces aux extrémités, espaces internes multiples réduits à un, caractères de contrôle refusés, texte normalisé (accents composés de façon unique), emoji et HTML acceptés tels quels (CA134 à CA136). Autre choix : liste de caractères autorisés, plus stricte mais qui refuse les emoji et certains accents. Recommandation : l'hypothèse ; 30 caractères tiennent sur 360 px et suffisent pour « travail » ou « rendez-vous médicaux ».
2. **Doublons : casse et accents.** Hypothèse : « Travail », « travail » et « TRAVAIL » sont le même nom (CA137), et « Cafe » et « Café » aussi. Autre choix : seulement la casse, ce qui autorise « Cafe » et « Café » ensemble mais prête à confusion. Recommandation : ignorer casse et accents ; le nom affiché reste celui saisi.
3. **Plafonds.** Hypothèse : 50 étiquettes par compte (`409` à la 51e, CA139) et 10 par tâche (`422`, CA152). 50 permet de ne pas paginer la liste ; 10 évite une tâche illisible à 360 px. Le code diffère car le premier cas dépend de l'état du compte et le second de la demande. Recommandation : ces chiffres, à ajuster si la cliente a un usage précis en tête.
4. **Filtre à plusieurs étiquettes : ET ou OU.** Hypothèse : ET, 5 étiquettes au plus (CA158) : chaque étiquette ajoutée réduit la liste, comme le statut qui s'ajoute au filtre. Autre choix : OU, qui élargit la liste, utile pour « travail ou maison » ; ou une seule étiquette à la fois, plus simple. Recommandation : ET ; le OU pourra s'ajouter avec un second paramètre si la cliente le demande.
5. **Désignation de l'étiquette dans le filtre.** Hypothèse : par identifiant (`label=3`), l'interface connaissant les identifiants par la liste. Autre choix : par nom, plus lisible dans l'adresse mais fragile au renommage et aux accents. Recommandation : identifiant.
6. **Comment attacher et détacher.** Hypothèse : la liste `labelIds` remplace tout l'ensemble des étiquettes de la tâche ; absente, rien ne change ; doublons ignorés (CA148, CA151). Autre choix : routes dédiées pour ajouter ou retirer une étiquette, plus fines mais plus d'appels. Recommandation : le remplacement complet, qui s'accorde avec un formulaire de tâche.
7. **Suppression d'une étiquette utilisée.** Hypothèse : elle est détachée des tâches, qui sont conservées, après confirmation avec le nombre de tâches (CA143, CA170). Autre choix : refuser tant qu'elle est utilisée (`409`), plus sûr mais pénible ; ou supprimer aussi les tâches, dangereux. Recommandation : détacher, avec confirmation.
8. **Limite de débit (429).** Hypothèse : aucune limite propre aux étiquettes, comme pour les tâches ; les plafonds de la question 3 bornent déjà le volume. Recommandation : ne pas en ajouter ; le `429` n'est donc pas attendu sur ces routes. Si la cliente veut le prévoir avant tout hébergement public, c'est à décider avec le lot 2.
9. **Création depuis le formulaire de tâche.** Hypothèse : non, on crée d'abord les étiquettes sur l'écran dédié, et le formulaire renvoie vers cet écran quand il n'y en a pas (CA171). Autre choix : champ « nouvelle étiquette » dans le formulaire, plus rapide mais qui multiplie les cas d'erreur et le travail de test. Recommandation : écran dédié d'abord, ajout du raccourci si l'usage le demande.
10. **Étiquettes pour les tiers ou les données sensibles.** Le nom est libre : une personne peut y mettre le nom d'un tiers ou une donnée sensible (santé, par exemple). Hypothèse : aucun contrôle, mais un court texte d'aide sur l'écran « Étiquettes » et sur la page « Données personnelles » demande de ne pas y mettre de données sensibles ni de noms de tiers. Recommandation : le texte d'aide, à faire relire avec le reste de la page (la spécification 005 demande déjà une relecture juridique).
11. **Contenu de l'export.** Hypothèse : liste complète des étiquettes du compte, et noms des étiquettes dans chaque tâche (CA179). Autre choix : seulement dans les tâches, ce qui perd les étiquettes inutilisées. Recommandation : l'hypothèse, pour que l'export soit complet.
12. **Filtre sur une étiquette inconnue.** Hypothèse : `422` (CA161), comme un statut inconnu (CA12), identique pour une étiquette d'autrui. Autre choix : `200` avec une liste vide, ce qui ne distingue plus une faute de frappe d'un filtre sans résultat. Recommandation : `422`.
13. **Place de l'écran.** Hypothèse : écran « Étiquettes » séparé, atteignable depuis la navigation. Autre choix : une section dans l'écran Compte. Recommandation : écran séparé, car ce n'est pas un réglage du compte mais un outil de travail.
14. **Changement du format des réponses.** Le champ `labels` s'ajoute à chaque tâche (CA150) : c'est un ajout, mais un client qui refuserait un champ inconnu casserait. Hypothèse : aucun client de ce type connu (l'interface web est servie avec l'API). Recommandation : accepter l'ajout et l'indiquer dans le README à la réalisation.
