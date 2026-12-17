# 002 - Déconnexion et limitation des inscriptions

Statut : validée par la cliente le 2026-12-17, avec les hypothèses recommandées de la section 5 (questions 1 à 7).

## 1. Contexte

La spécification 001 permet de s'inscrire et de se connecter, mais une connexion ne peut pas être terminée avant son expiration (une heure). L'inscription n'est pas limitée : n'importe qui peut créer des comptes en grand nombre. La cliente demande de pouvoir se déconnecter et de limiter les inscriptions pour éviter les abus.

## 2. Stories

- **S8** - En tant qu'utilisateur connecté, je veux me déconnecter afin que ma connexion ne puisse plus servir, par exemple sur un appareil partagé ou perdu.
- **S9** - En tant que responsable du service, je veux que le nombre d'inscriptions soit limité afin d'éviter la création de comptes en masse.

## 3. Critères d'acceptation

Hypothèses retenues (voir section 5) : la déconnexion ne ferme que la connexion utilisée pour la demander ; une origine de demande ne peut faire que 5 tentatives d'inscription par heure, qu'elles réussissent ou non.

**Déconnexion (S8)**
- CA23. Étant donné un utilisateur connecté, quand il se déconnecte, alors la demande réussit et la connexion utilisée ne permet plus d'appeler aucune fonction réservée.
- CA24. Étant donné un utilisateur déconnecté, quand il réutilise l'ancienne connexion pour consulter ses tâches, alors l'accès est refusé comme en CA6 et aucune donnée n'est révélée.
- CA25. Étant donné un utilisateur déconnecté, quand il se connecte de nouveau avec ses identifiants, alors il obtient une nouvelle connexion valable (CA4) et retrouve toutes ses tâches inchangées.
- CA26. Étant donné un utilisateur non connecté, avec une connexion déjà terminée, expirée, inconnue ou mal formée, quand il demande à se déconnecter, alors l'accès est refusé comme en CA6.
- CA27. Étant donné un utilisateur connecté sur deux appareils (deux connexions), quand il se déconnecte depuis l'un, alors l'autre connexion reste valable.
- CA28. Étant donné deux utilisateurs connectés, quand l'un se déconnecte, alors la connexion de l'autre n'est pas affectée. Aucune demande ne permet de déconnecter un autre utilisateur.
- CA29. Étant donné une déconnexion réussie, quand on consulte les tâches ou les comptes, alors aucune tâche ni aucun compte n'a été modifié ou supprimé.

**Limitation des inscriptions (S9)**
- CA30. Étant donné une origine n'ayant fait aucune tentative récente (cas initial, sans historique), quand un visiteur s'inscrit avec des données valides, alors l'inscription réussit comme en CA1.
- CA31. Étant donné une origine ayant déjà fait 5 tentatives d'inscription dans l'heure, quand elle en tente une sixième, même avec des données valides, alors elle est refusée, aucun compte n'est créé, et la réponse indique qu'il y a trop de tentatives et dans combien de temps réessayer.
- CA32. Étant donné une tentative refusée pour données invalides (CA3) ou e-mail déjà utilisé (CA2), quand elle est comptée, alors elle consomme une des 5 tentatives, comme une inscription réussie.
- CA33. Étant donné une origine bloquée, quand le délai indiqué est écoulé, alors elle peut de nouveau s'inscrire.
- CA34. Étant donné une origine bloquée, quand un visiteur d'une autre origine s'inscrit, alors son inscription n'est pas affectée.
- CA35. Étant donné une origine bloquée, quand un utilisateur déjà inscrit se connecte ou appelle ses tâches, alors ces fonctions restent disponibles et la limite ne les concerne pas.
- CA36. Étant donné une origine bloquée, quand elle envoie des données invalides, alors elle reçoit le refus de limitation (CA31), sans détail des champs en erreur ni indication que l'e-mail existe.

## 4. Hors périmètre

- Déconnexion de tous les appareils en une demande, liste ou fermeture à distance des connexions (déjà exclue par 001).
- Renouvellement de connexion, modification de la durée d'une connexion, plafond du nombre de connexions par utilisateur.
- Limitation d'autres fonctions (tâches, connexion déjà limitée par 001), liste noire manuelle, CAPTCHA, confirmation de l'e-mail, alerte à l'équipe en cas d'abus.
- Débloquer une origine à la main, outil d'administration, rôles administrateur.
- Correction de la révélation de l'existence d'un e-mail (CA2, limite connue).
- Mot de passe oublié, suppression de compte, RGPD.
- Interface web ou mobile.

## 5. Questions ouvertes

Tranchées par la cliente le 2026-12-17 : les recommandations 1 à 7 sont retenues, la question 8 reste ouverte. Chaque ligne donne l'hypothèse retenue ci-dessus et la recommandation.

1. **Portée de la déconnexion.** Hypothèse : seule la connexion utilisée est fermée (CA27). Autre choix : fermer toutes les connexions de l'utilisateur. Recommandation : garder l'hypothèse ; la fermeture de toutes les connexions sera une story à part si besoin.
2. **Nombre et durée.** Hypothèse : 5 tentatives par heure. Une valeur plus basse freine mieux les abus, mais bloque plus vite les vrais visiteurs d'un même réseau (bureau, école). Recommandation : 5 par heure pour le pilote, à ajuster après observation.
3. **Définition de « origine ».** Hypothèse : l'adresse réseau d'où vient la demande, car un visiteur n'a pas encore de compte. Limite : plusieurs personnes derrière une même adresse partagent la limite, et un abuseur peut changer d'adresse. Recommandation : accepter cette limite pour le pilote.
4. **Ce qui compte comme une inscription.** Hypothèse : toute tentative compte, réussie ou refusée (CA32), pour empêcher d'essayer de nombreux e-mails. Autre choix : ne compter que les comptes créés. Recommandation : compter toutes les tentatives.
5. **Ordre des contrôles.** Hypothèse : la limite passe avant la validation (CA36), pour qu'un bloqué ne puisse plus sonder les e-mails. Recommandation : garder cet ordre.
6. **Déconnexion répétée.** Hypothèse : la seconde demande est refusée comme tout appel non connecté (CA26). Autre choix : la traiter comme un succès. Recommandation : garder le refus, plus simple et cohérent avec CA6.
7. **Message de blocage.** Hypothèse : le refus indique le délai d'attente (CA31). Recommandation : l'indiquer, car il aide le vrai visiteur et ne révèle rien de sensible.
8. **Pilote ou public.** Cette limite ne remplace pas les points listés dans les limites connues du README (RGPD, etc.) avant ouverture au public. Faut-il les planifier ?
