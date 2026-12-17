# 004 - Interface web

Statut : validée par la cliente le 2026-12-17, avec les recommandations de la section 5.

## 1. Contexte

L'API (specs 001 à 003) ne s'utilise aujourd'hui qu'avec des outils techniques. La cliente demande une interface web, utilisable dans un navigateur, pour s'inscrire, se connecter, gérer ses tâches et supprimer son compte. L'API ne change pas, sauf besoin démontré (voir question 8).

## 2. Stories

- **S12** - En tant que visiteur, je veux m'inscrire et me connecter depuis une page web afin d'accéder à mes tâches sans outil technique.
- **S13** - En tant qu'utilisateur connecté, je veux me déconnecter afin de protéger mon compte sur un appareil partagé.
- **S14** - En tant qu'utilisateur connecté, je veux lister mes tâches (filtre de statut, pages), en créer, modifier et supprimer afin d'organiser mon travail.
- **S15** - En tant qu'utilisateur connecté, je veux supprimer mon compte en confirmant mon mot de passe afin de quitter le service.
- **S16** - En tant qu'utilisateur, je veux des messages clairs en cas d'erreur, et une interface utilisable au clavier et sur téléphone afin de ne jamais rester bloqué.

## 3. Critères d'acceptation

Hypothèses retenues (voir section 5) : la session survit au rechargement de la page, mais pas à la fermeture de l'onglet ou du navigateur, et dure une heure au plus ; l'interface est en français ; la suppression d'une tâche demande une confirmation ; après inscription, l'utilisateur doit se connecter.

Les règles de validation et les messages d'erreur sont ceux de l'API (README) ; l'interface les affiche, elle n'en invente pas.

**Inscription et connexion (S12)**
- CA50. Étant donné un visiteur, quand il s'inscrit avec un e-mail et un mot de passe valides, alors il voit que son compte est créé et qu'il peut se connecter (voir question 4).
- CA51. Étant donné un visiteur, quand il se connecte avec des identifiants valides, alors il arrive sur sa liste de tâches.
- CA52. Étant donné des identifiants refusés, quand il valide la connexion, alors un message unique « identifiants incorrects » s'affiche, sans dire si l'e-mail existe, et le mot de passe saisi est vidé.
- CA53. Étant donné des données invalides (e-mail mal formé, mot de passe trop court, champ vide) ou un e-mail déjà inscrit, quand il valide, alors chaque erreur s'affiche près du champ concerné, et les valeurs saisies, sauf le mot de passe, sont conservées.

**Visiteur non connecté et session (S12, S13)**
- CA54. Étant donné un visiteur non connecté, quand il ouvre une page réservée (tâches, compte), alors il est dirigé vers la connexion et aucune tâche n'est affichée.
- CA55. Étant donné un utilisateur connecté depuis plus d'une heure, quand il agit (liste, création, etc.) et que l'API répond 401, alors il est dirigé vers la connexion avec un message « session expirée », sans perdre la page demandée si possible, et aucune donnée de la session ne reste affichée.
- CA56. Étant donné un utilisateur connecté, quand il se déconnecte, alors il revient à la connexion, et le bouton « précédent » du navigateur n'affiche plus ses tâches.
- CA57. Étant donné une déconnexion dont l'appel échoue (serveur injoignable ou 401), quand l'utilisateur se déconnecte, alors l'interface le considère quand même déconnecté sur cet appareil.
- CA58. Étant donné un utilisateur connecté, quand il recharge la page dans le même onglet, alors il reste connecté, dans la limite d'une heure ; quand il ouvre l'interface dans un nouvel onglet ou après avoir fermé le navigateur, alors il doit se connecter (voir question 1).

**Liste des tâches (S14)**
- CA59. Étant donné un utilisateur ayant des tâches, quand il ouvre la liste, alors il voit ses tâches de la plus récente à la plus ancienne, 20 par page, avec titre, statut, priorité et échéance, et le nombre total.
- CA60. Étant donné un filtre de statut choisi, quand la liste se met à jour, alors seules les tâches de ce statut s'affichent, la pagination repart de la page 1 et le filtre actif est visible.
- CA61. Étant donné plusieurs pages, quand l'utilisateur change de page, alors la page demandée s'affiche, et les contrôles « précédent » et « suivant » sont inactifs aux extrémités.
- CA62. Étant donné un utilisateur sans aucune tâche, quand il ouvre la liste, alors un message « vous n'avez encore aucune tâche » s'affiche avec un accès à la création.
- CA63. Étant donné un filtre qui ne correspond à aucune tâche alors que l'utilisateur en possède, quand la liste s'affiche, alors un message « aucune tâche avec ce statut » (distinct de CA62) s'affiche avec un moyen de retirer le filtre.
- CA64. Étant donné une page au-delà de la dernière (par exemple après une suppression), quand la liste s'affiche, alors l'utilisateur est ramené à la dernière page non vide, ou à CA62 / CA63 s'il n'y en a plus.

**Création et modification (S14)**
- CA65. Étant donné un titre valide, quand l'utilisateur crée une tâche, alors elle apparaît dans la liste avec le statut « à faire » et la priorité « normale » par défaut.
- CA66. Étant donné une tâche existante, quand l'utilisateur la modifie (titre, description, statut, priorité, échéance) avec des données valides, alors la liste affiche les nouvelles valeurs.
- CA67. Étant donné des données invalides (titre vide ou de plus de 120 caractères, description de plus de 2000, date incorrecte), quand il valide, alors chaque erreur s'affiche près de son champ, la saisie est conservée et rien n'est enregistré.
- CA68. Étant donné un formulaire envoyé, quand la réponse n'est pas encore arrivée, alors le bouton est inactif pour empêcher un double envoi (une seule tâche créée).

**Suppression d'une tâche (S14)**
- CA69. Étant donné une tâche, quand l'utilisateur demande sa suppression, alors une confirmation explicite mentionnant le titre est demandée avant tout effacement, et l'annuler ne supprime rien.
- CA70. Étant donné une suppression confirmée, quand elle réussit, alors la tâche disparaît de la liste.

**Tâche d'autrui ou introuvable (S14)**
- CA71. Étant donné une tâche inexistante, supprimée entre-temps ou appartenant à un autre utilisateur (même réponse 404), quand l'utilisateur tente de la modifier ou de la supprimer, alors un message « tâche introuvable » s'affiche, sans révéler laquelle des deux situations s'applique, et la liste est rafraîchie.
- CA72. Étant donné l'adresse d'une tâche inexistante ou d'autrui saisie directement dans le navigateur, quand la page s'ouvre, alors le même message « tâche introuvable » s'affiche et aucune donnée n'est montrée.

**Suppression du compte (S15)**
- CA73. Étant donné un utilisateur connecté, quand il demande la suppression du compte, alors un écran lui explique que la suppression est immédiate et définitive (compte, tâches, connexions de tous les appareils) et lui demande son mot de passe.
- CA74. Étant donné le bon mot de passe, quand il confirme, alors il est déconnecté, informé que son compte est supprimé et ramené à l'accueil public.
- CA75. Étant donné un mauvais mot de passe (403), quand il confirme, alors « mot de passe incorrect » s'affiche près du champ, rien n'est supprimé et il reste connecté.
- CA76. Étant donné un mot de passe vide, quand il confirme, alors l'erreur s'affiche près du champ.

**Erreurs de service (S16)**
- CA77. Étant donné une requête en cours, quand la réponse tarde, alors un indicateur de chargement est visible et la zone concernée n'affiche pas de données périmées comme à jour.
- CA78. Étant donné un serveur injoignable ou une coupure réseau, quand une action échoue, alors un message « service injoignable, réessayez » s'affiche, avec la possibilité de réessayer, la saisie est conservée et l'utilisateur reste connecté.
- CA79. Étant donné une réponse 429 (inscription, connexion, suppression de compte), quand elle arrive, alors un message « trop de tentatives » indique dans combien de temps réessayer d'après le délai de l'API, sans détail sur les données saisies.
- CA80. Étant donné une réponse 500 ou imprévue, quand elle arrive, alors un message générique s'affiche, sans trace ni détail technique, la saisie est conservée et, pour la suppression du compte, l'utilisateur est invité à vérifier en se reconnectant.
- CA81. Étant donné une réponse d'erreur (jamais de trace côté API), quand elle est affichée, alors aucun jeton, mot de passe ni donnée technique n'apparaît dans la page.

**Contenu affiché (S16)**
- CA82. Étant donné un titre ou une description contenant du HTML ou du script (par exemple `<b>x</b>` ou `<script>`), quand ils s'affichent (liste, formulaire de modification, confirmations), alors ce texte apparaît tel quel, sans mise en forme ni exécution.

**Accessibilité et téléphone (S16)**
- CA83. Étant donné n'importe quel formulaire, quand on le parcourt, alors chaque champ a une étiquette visible associée, et chaque message d'erreur est rattaché à son champ et signalé aux lecteurs d'écran.
- CA84. Étant donné un utilisateur qui n'utilise que le clavier, quand il parcourt l'interface, alors il peut tout faire (inscription, connexion, filtre, pagination, création, modification, suppression, confirmations, déconnexion), le focus est toujours visible, et l'ouverture d'une confirmation place le focus dedans et la ferme avec Échap.
- CA85. Étant donné un écran de téléphone d'environ 360 px de large, quand l'utilisateur utilise l'interface, alors tout reste utilisable sans défilement horizontal, avec des zones à toucher assez grandes.

## 4. Hors périmètre

- Modification de l'API, sauf besoin démontré (question 8).
- Mot de passe oublié, changement de mot de passe ou d'e-mail, confirmation d'e-mail.
- Recherche texte, tri, autres filtres que le statut, affichage en tableau de bord.
- Annulation d'une suppression de tâche ou de compte.
- Application mobile native, mode hors ligne, notifications.
- Plusieurs langues, thèmes, personnalisation.
- Choix du framework, du stockage de la session et de l'hébergement de l'interface (relève de l'ADR).

## 5. Questions ouvertes

1. **Rester connecté après rechargement.** Hypothèse : oui dans le même onglet, non après sa fermeture, une heure au plus (CA55, CA58). Autres choix : se reconnecter à chaque rechargement, plus strict mais pénible ; rester connecté après fermeture du navigateur, plus confortable mais risqué sur un appareil partagé. Recommandation : l'hypothèse.
2. **Langue.** Hypothèse : français seulement, comme les messages de l'API. Recommandation : français, sans mécanisme multilingue.
3. **Confirmation de suppression d'une tâche.** Hypothèse : confirmation demandée (CA69), la suppression étant définitive. Autre choix : suppression directe, plus rapide. Recommandation : confirmer.
4. **Connexion après inscription.** L'API ne renvoie pas de jeton à l'inscription ; se connecter automatiquement obligerait l'interface à garder le mot de passe un instant et à consommer une tentative de connexion. Hypothèse : retour à la connexion avec e-mail prérempli (CA50). Autre choix : connexion automatique. Recommandation : retour à la connexion.
5. **Compteur d'inscriptions.** La limite de 5 tentatives par heure et par IP (002) est partagée par toutes les personnes derrière une même adresse. Hypothèse : on affiche seulement le délai (CA79). Recommandation : accepter cette limite pour le pilote.
6. **Page demandée après reconnexion.** Hypothèse : après expiration, l'utilisateur retrouve la page où il était (CA55). Recommandation : le faire pour la liste avec son filtre et sa page, sans exiger plus.
7. **Navigateurs pris en charge.** Hypothèse : les versions récentes des principaux navigateurs. Recommandation : les deux dernières versions de Chrome, Edge, Firefox et Safari.
8. **Besoin d'évolution de l'API.** Aucun n'est démontré. Si l'interface est servie depuis une adresse différente de l'API, le navigateur peut refuser les appels sans autorisation côté API. Hypothèse : même adresse, donc aucun changement. Recommandation : confirmer l'hébergement avant de lancer les développements ; sinon ouvrir une demande de changement distincte.
9. **Confirmation de l'abandon d'un formulaire.** Hypothèse : aucune alerte si l'utilisateur quitte un formulaire rempli. Recommandation : ne rien ajouter.
