# 001 - Gestion des tâches personnelles

Statut : validée par la cliente le 2026-12-15.

## 1. Contexte

La cliente veut une API de gestion des tâches personnelles où chaque utilisateur organise son travail. Chaque utilisateur doit donc avoir un compte et ne voir que ses propres tâches. Projet pilote : la première version reste volontairement petite.

## 2. Stories

- **S1** - En tant que visiteur, je veux créer un compte afin d'avoir mon espace personnel.
- **S2** - En tant qu'utilisateur inscrit, je veux me connecter afin d'accéder à mes tâches.
- **S3** - En tant qu'utilisateur connecté, je veux créer une tâche afin de noter ce que j'ai à faire.
- **S4** - En tant qu'utilisateur connecté, je veux lister mes tâches, avec un filtre par statut, afin de voir mon travail en cours.
- **S5** - En tant qu'utilisateur connecté, je veux modifier une tâche (dont son statut) afin de suivre son avancement.
- **S6** - En tant qu'utilisateur connecté, je veux supprimer une tâche afin de retirer ce qui n'est plus utile.
- **S7** - En tant qu'utilisateur connecté, je veux consulter une de mes tâches afin d'en voir le détail.

## 3. Critères d'acceptation

Une tâche a un titre (obligatoire, 1 à 120 caractères), une description (facultative, 2000 caractères max), un statut (`a_faire`, `en_cours`, `terminee`, défaut `a_faire`), une priorité (`basse`, `normale`, `haute`, défaut `normale`) et une échéance facultative (date, passée ou future).
L'identifiant de connexion est l'adresse e-mail ; le mot de passe a au moins 12 caractères. La connexion est valable une heure.

**Inscription (S1)**
- CA1. Étant donné un e-mail valide non utilisé et un mot de passe conforme, quand le visiteur s'inscrit, alors le compte est créé et le mot de passe n'est jamais renvoyé.
- CA2. Étant donné un e-mail déjà utilisé, quand le visiteur s'inscrit, alors l'inscription est refusée avec un message d'erreur.
- CA3. Étant donné un e-mail mal formé, un mot de passe trop court ou un champ manquant, quand le visiteur s'inscrit, alors l'inscription est refusée et chaque champ en erreur est indiqué.

**Connexion (S2)**
- CA4. Étant donné un compte existant, quand l'utilisateur fournit les bons identifiants, alors il est connecté et peut appeler les fonctions réservées.
- CA5. Étant donné des identifiants erronés (mauvais mot de passe ou compte inconnu), quand l'utilisateur se connecte, alors l'accès est refusé avec un message identique dans les deux cas.

**Accès protégé (toutes les stories de tâches)**
- CA6. Étant donné un utilisateur non connecté (ou dont la connexion n'est plus valide), quand il appelle une fonction de tâche, alors l'accès est refusé et aucune donnée n'est révélée.

**Création (S3)**
- CA7. Étant donné un utilisateur connecté, quand il crée une tâche avec un titre valide, alors la tâche est enregistrée à son nom avec le statut `a_faire` et la priorité `normale` par défaut et lui est renvoyée.
- CA8. Étant donné un titre absent, vide ou trop long, un statut ou une priorité inconnus, ou une échéance invalide, quand il crée une tâche, alors la création est refusée et chaque champ en erreur est indiqué.

**Liste (S4)**
- CA9. Étant donné un utilisateur ayant des tâches, quand il consulte la liste, alors il obtient uniquement ses tâches, de la plus récente à la plus ancienne.
- CA10. Étant donné un utilisateur sans tâche, quand il consulte la liste, alors il obtient une liste vide (et non une erreur).
- CA11. Étant donné des tâches de statuts variés, quand il filtre par un statut, alors seules les tâches de ce statut lui sont renvoyées.
- CA12. Étant donné un statut de filtre inconnu, quand il consulte la liste, alors la demande est refusée avec un message d'erreur.
- CA13. Étant donné d'autres utilisateurs possédant des tâches, quand il consulte la liste, alors aucune de leurs tâches n'apparaît.
- CA19. Étant donné plus de 20 tâches, quand il consulte la liste, alors il obtient 20 tâches par page, peut demander une autre page et connaît le nombre total de tâches.
- CA20. Étant donné un numéro de page invalide (zéro, négatif, non numérique), quand il consulte la liste, alors la demande est refusée. Une page au-delà de la dernière renvoie une liste vide.

**Consultation (S7)**
- CA21. Étant donné une de ses tâches, quand il la consulte, alors tous ses champs lui sont renvoyés.
- CA22. Étant donné la tâche d'un autre utilisateur ou une tâche inexistante, quand il la consulte, alors il reçoit la même réponse « introuvable » dans les deux cas.

**Modification (S5)**
- CA14. Étant donné une de ses tâches, quand il modifie un ou plusieurs champs avec des valeurs valides, alors la tâche est mise à jour et renvoyée.
- CA15. Étant donné des valeurs invalides (mêmes règles que CA8), quand il modifie une tâche, alors la modification est refusée et la tâche reste inchangée.
- CA16. Étant donné la tâche d'un autre utilisateur ou une tâche inexistante, quand il tente de la modifier, alors il reçoit la même réponse « introuvable » dans les deux cas et rien n'est modifié.

**Suppression (S6)**
- CA17. Étant donné une de ses tâches, quand il la supprime, alors elle n'apparaît plus dans sa liste et ne peut plus être consultée.
- CA18. Étant donné la tâche d'un autre utilisateur ou une tâche inexistante, quand il tente de la supprimer, alors il reçoit la réponse « introuvable » et rien n'est supprimé.

## 4. Hors périmètre

- Catégories, étiquettes, projets, sous-tâches, pièces jointes, commentaires.
- Rappels et notifications, tâches récurrentes.
- Tri personnalisé, recherche texte, autres filtres (priorité, échéance, etc.).
- Partage ou collaboration entre utilisateurs, rôles administrateur.
- Mot de passe oublié, changement de mot de passe ou d'e-mail, confirmation de l'e-mail, suppression de compte, déconnexion à distance.
- Récupération d'une tâche supprimée (suppression définitive).
- Interface web ou mobile.

## 5. Questions ouvertes

Données personnelles : le pilote n'utilise que des comptes fictifs. Avant toute ouverture à de vrais utilisateurs, traiter la conservation et la suppression des comptes (RGPD).
