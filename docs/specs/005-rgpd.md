# 005 - Protection des données personnelles (RGPD)

Statut : validée par la cliente le 2026-12-17, avec les recommandations de la section 5. Le journal binaire de MySQL est désactivé (question 4).

**Découpage choisi par la cliente.** Lot 1, réalisé maintenant : CA86 à CA90, CA92 à CA106, CA108, CA109, CA112, CA118 à CA120, CA128 à CA130. Lot 2, après le choix de l'hébergeur : CA91, CA107, CA110 (reporté par la cliente le 2026-12-18), CA111, CA113 à CA117 (comptes inactifs et prévenance par e-mail), CA121 à CA127 (production). Tant que le lot 2 n'est pas fait, l'application n'est pas ouverte au public (CA127) et la page ne promet rien que le lot 1 ne tienne.

> **Ce document n'est pas un avis juridique.** Il traduit une demande en critères vérifiables. Il doit être relu par une personne compétente (juriste ou délégué à la protection des données) avant l'ouverture au public. Les durées, bases légales et textes proposés ici sont des hypothèses de travail, pas des conseils.

## 1. Contexte

Jusqu'ici, le projet n'utilise que des comptes fictifs (README, limites connues). Avant d'accueillir de vraies personnes, la cliente veut que l'application informe ses utilisateurs, leur rende leurs données, annonce combien de temps tout est gardé, ne collecte rien de superflu et soit exploitable en production. La suppression de compte (003) existe ; elle ne couvre ni les copies, ni l'information, ni l'export.

Données traitées aujourd'hui : e-mail, mot de passe haché, jetons hachés avec expiration (une heure), tâches (titre, description, statut, priorité, échéance), compteurs du limiteur dans le cache (adresse IP en clair pour l'inscription), journaux PHP, journal binaire MySQL (30 jours par défaut). Aucune sauvegarde, aucun hébergement choisi, aucun cookie ni mesure d'audience. Le jeton de session est gardé dans le navigateur (`sessionStorage`, ADR 004).

## 2. Stories

- **S17** - En tant que visiteur ou utilisateur, je veux lire clairement qui traite mes données, pourquoi et combien de temps, depuis n'importe quel écran, afin de décider en connaissance de cause.
- **S18** - En tant qu'utilisateur connecté, je veux télécharger toutes mes données dans un format lisible et réutilisable afin de les consulter ou de les reprendre ailleurs.
- **S19** - En tant qu'utilisateur qui supprime son compte, je veux savoir ce qu'il advient des copies (journaux, compteurs, sauvegardes) et en combien de temps elles disparaissent afin que l'effacement soit réel.
- **S20** - En tant qu'utilisateur, je veux que mes données ne soient pas gardées sans limite afin qu'un compte abandonné ou une trace technique ne traîne pas indéfiniment.
- **S21** - En tant qu'utilisateur, je veux que le service ne collecte que le nécessaire et n'écrive aucune donnée personnelle dans ses journaux afin de limiter les fuites.
- **S22** - En tant qu'utilisateur, je veux que le service soit sécurisé avant d'être ouvert (HTTPS, production, en-têtes) afin que mes données ne circulent pas en clair.
- **S23** - En tant que responsable du service (la cliente), je veux un registre des traitements prérempli afin de n'avoir plus qu'à le compléter et le tenir à jour.

## 3. Critères d'acceptation

Hypothèses retenues (voir section 5) : les valeurs entre crochets, comme [D2], sont les durées des questions ouvertes ; tant qu'elles ne sont pas tranchées, les critères s'appliquent avec ces symboles. Les comptes et adresses des exemples sont fictifs (`example.com`).

**Information des personnes (S17)**
- CA86. Étant donné un visiteur non connecté, quand il ouvre la page « Données personnelles », alors elle s'affiche sans connexion, en français.
- CA87. Étant donné n'importe quel écran de l'interface (accueil, inscription, connexion, tâches, compte, page « introuvable »), connecté ou non, quand il s'affiche, alors un lien « Données personnelles » est visible, atteignable au clavier, et utilisable à 360 px de large.
- CA88. Étant donné l'écran d'inscription, quand il s'affiche, alors un texte placé près du bouton d'inscription renvoie vers la page, avant tout envoi. Aucune case à cocher n'est ajoutée (pas de consentement, voir hors périmètre).
- CA89. Étant donné la page, quand on la lit, alors elle contient au minimum : le responsable du traitement, les finalités, la base légale, les données traitées (dont l'adresse IP utilisée pour limiter les inscriptions et le jeton gardé dans le navigateur), les durées de conservation, les destinataires, les droits (accès, portabilité, rectification, effacement, opposition, limitation), le contact, la possibilité de réclamation auprès de la CNIL.
- CA90. Étant donné une information que seule la cliente peut fournir (identité du responsable, contact, hébergeur, base légale retenue), quand elle n'est pas encore connue, alors la page affiche un champ visible « À compléter par la cliente », jamais une valeur inventée.
- CA91. Étant donné l'ouverture au public, quand on contrôle la page et le registre (CA128), alors aucun « À compléter » ne subsiste.
- CA92. Étant donné une personne qui ne peut pas se connecter, quand elle lit la page, alors elle y trouve comment exercer ses droits (contact) et le délai de réponse annoncé [D7].
- CA93. Étant donné la page, quand on compare ses durées et ses données à cette spécification et au registre, alors elles sont identiques.
- CA94. Étant donné la page, quand elle s'affiche, alors elle respecte l'accessibilité de CA83 à CA85 et ne charge aucune ressource extérieure.

**Accès et portabilité (S18)**
- CA95. Étant donné un utilisateur connecté ayant des tâches, quand il demande l'export depuis l'écran Compte, alors il reçoit un fichier contenant son e-mail et toutes ses tâches (titre, description, statut, priorité, échéance), y compris au-delà de la première page de 20.
- CA96. Étant donné l'export, quand on lit le fichier, alors il est dans un format ouvert, lisible par une personne et réutilisable par un logiciel [D3], en UTF-8, sans perte des accents ni du texte saisi (y compris du HTML tel quel, CA82).
- CA97. Étant donné l'export, quand on le lit, alors il ne contient ni mot de passe haché, ni jeton, ni donnée d'un autre utilisateur.
- CA98. Étant donné un utilisateur sans aucune tâche, quand il exporte, alors il reçoit un fichier valide avec son e-mail et une liste de tâches vide.
- CA99. Étant donné un utilisateur non connecté, ou dont la connexion est absente, expirée, fermée ou mal formée, quand il demande l'export, alors l'accès est refusé comme en CA6 et rien n'est renvoyé.
- CA100. Étant donné deux utilisateurs, quand chacun exporte, alors chacun ne reçoit que ses données. Aucun identifiant ni e-mail lu dans la demande ne change le compte exporté.
- CA101. Étant donné l'export, quand il est demandé, alors rien n'est modifié ni supprimé dans le compte, et la réponse n'est conservée ni par le navigateur ni par un intermédiaire (comme CA81 pour les secrets).
- CA102. Étant donné trop de demandes d'export en peu de temps [D8], quand une demande de plus arrive, alors elle est refusée avec le délai pour réessayer, comme CA79.
- CA103. Étant donné une coupure réseau ou une erreur pendant l'export, quand elle survient, alors le message de CA78 ou CA80 s'affiche, sans donnée partielle présentée comme complète.

**Effacement et copies (S19)**
- CA104. Étant donné un compte supprimé (CA37, CA38), quand on regarde la base, alors le compte, les tâches et les jetons ont disparu, comme aujourd'hui.
- CA105. Étant donné l'écran de suppression (CA73), quand il s'affiche, alors il annonce que les copies techniques disparaissent au plus tard après les durées de CA108 à CA111, et renvoie vers la page « Données personnelles ».
- CA106. Étant donné la page, quand on la lit, alors elle dit pour chaque copie (journal binaire, compteurs, journaux, sauvegardes) si elle existe et sa durée maximale. Une copie qui n'existe pas n'est pas annoncée, une copie qui existe n'est pas omise.
- CA107. Étant donné une sauvegarde restaurée (quand il y en aura), quand le service redémarre, alors les comptes supprimés depuis la date de cette sauvegarde sont de nouveau supprimés avant que quiconque puisse se connecter.

**Durées de conservation (S20)**
- CA108. Étant donné le journal binaire de MySQL, quand une ligne de compte supprimé a dépassé [D4], alors elle n'existe plus (ou le journal est désactivé si la cliente le choisit).
- CA109. Étant donné un compteur du limiteur (inscription, connexion, suppression), quand sa fenêtre est terminée depuis plus de [D5], alors il n'existe plus nulle part, même si personne ne se connecte ni ne s'inscrit.
- CA110. Étant donné des journaux d'exploitation, quand une ligne a plus de [D6], alors elle est supprimée.
- CA111. Étant donné une sauvegarde (quand il y en aura), quand elle a plus de [D9], alors elle est supprimée.
- CA112. Étant donné un jeton expiré depuis plus de [D5], quand on regarde la base, alors il n'existe plus, même si personne ne se connecte.
- CA113. Étant donné un compte sans connexion depuis plus de [D2], quand le contrôle d'inactivité a lieu, alors le compte et ses tâches sont supprimés comme en CA37 et CA38, et l'adresse est libre (CA47).
- CA114. Étant donné un compte dont la dernière connexion date de moins que [D2], ou une connexion faite à l'instant, quand le contrôle a lieu, alors rien n'est supprimé. Un compte n'est supprimé qu'une fois la durée complète écoulée.
- CA115. Étant donné les comptes existants au moment de la mise en place, quand le contrôle a lieu pour la première fois, alors ils sont considérés comme actifs à cette date et non supprimés aussitôt.
- CA116. Étant donné une durée d'inactivité, quand elle approche, alors le titulaire est prévenu [D2] avant la suppression ; s'il se connecte, le délai repart.
- CA117. Étant donné la date de dernière connexion (nouvelle donnée), quand elle est stockée, alors elle apparaît sur la page, dans le registre et dans l'export (CA95), et disparaît avec le compte.

**Minimisation (S21)**
- CA118. Étant donné chaque écran et chaque appel de l'API, quand on observe les échanges et le navigateur, alors aucune donnée personnelle n'est collectée en plus de celles listées en section 1 (et de CA117), aucun cookie n'est posé, aucun outil de mesure ou ressource tierce n'est chargé.
- CA119. Étant donné des demandes avec e-mail, mot de passe, jeton et contenu de tâche (inscription refusée, 401, 403, 422, 429, 500), quand on lit les journaux de l'application, alors aucune ligne ne contient ces valeurs.
- CA120. Étant donné les compteurs du limiteur, quand on les lit, alors aucun ne contient d'adresse IP lisible ni d'e-mail lisible (aujourd'hui l'inscription garde l'IP en clair, voir question 13).
- CA121. Étant donné les journaux d'accès du serveur web (selon l'hébergement), quand ils existent, alors leur contenu et leur durée sont connus, déclarés sur la page et dans le registre.

**Sécurité avant ouverture (S22)**
- CA122. Étant donné l'adresse publique, quand on la contrôle avant l'ouverture, alors :
  - une demande en HTTP n'est jamais servie en clair (redirection ou refus), pages et API ; l'API et l'interface envoient la consigne de rester en HTTPS ;
  - l'environnement est la production, sans mode de débogage : une erreur n'affiche ni trace ni nom de classe, et les routes réservées au développement (par exemple `/_error/500`) répondent 404 ;
  - la base n'est joignable que depuis le service, jamais depuis Internet, et aucun mot de passe de développement ni secret n'est utilisé ou versionné.
- CA123. Étant donné les fichiers de l'interface (`/build/app.js`, `/build/app.css`), quand on les demande en production, alors ils portent les mêmes en-têtes de sécurité que la page (type non détectable, politique de contenu, politique de référent), et une règle de cache explicite ; une adresse inconnue répond le 404 de l'application, pas celui du serveur.
- CA124. Étant donné la page HTML, l'API et l'export, quand ils répondent, alors les en-têtes déjà posés (ADR 004) le sont toujours, et les réponses contenant des données personnelles ne sont pas mises en cache.
- CA125. Étant donné un service derrière un intermédiaire (proxy, répartiteur), quand deux visiteurs d'adresses différentes s'inscrivent, alors la limite (002) les distingue ; quand un visiteur falsifie l'adresse transmise, alors elle est ignorée (README, limites).
- CA126. Étant donné l'ouverture, quand on lance les contrôles de dépendances (`composer audit`, `npm audit`), alors aucune vulnérabilité connue de gravité haute ou critique n'est ouverte, ou la cliente l'accepte par écrit.
- CA127. Étant donné cette liste, quand un point (CA122 à CA126, ou une question ouverte bloquante) n'est pas satisfait, alors l'ouverture au public n'a pas lieu ; la cliente confirme la liste avant l'ouverture.

**Registre des traitements (S23)**
- CA128. Étant donné le dépôt, quand on ouvre `docs/registre-traitements.md`, alors il décrit un traitement par ligne : comptes et connexion, tâches, limitation des abus (compteurs), journaux et journal binaire, sauvegardes ; avec pour chacun finalité, base légale, données, personnes concernées, destinataires, durée, mesures de sécurité, transferts hors Union européenne.
- CA129. Étant donné une information que seule la cliente peut fournir, quand elle manque, alors la case porte « À compléter par la cliente », sans valeur inventée.
- CA130. Étant donné le registre, quand on le compare à la page « Données personnelles », alors données et durées sont identiques (CA93) ; il ne contient que des exemples fictifs.

## 4. Hors périmètre

- Choix de l'hébergeur, contrats de sous-traitance, analyse d'impact.
- Consentement : pas de cookie ni de mesure d'audience, donc pas de bandeau. Si l'un d'eux est ajouté plus tard, cette spécification est à rouvrir.
- Mot de passe oublié, changement de mot de passe ou d'e-mail, confirmation d'e-mail.
- Mineurs : vérification d'âge, accord parental (seule la mention de l'âge minimum, question 8).
- Procédure en cas de violation de données, désignation d'un délégué.
- Choix techniques (outil de sauvegarde, de chiffrement, de rotation des journaux) : relèvent de l'ADR.

## 5. Questions ouvertes

Chaque question donne l'hypothèse de travail, puis la recommandation.

1. **Identité et contact du responsable.** Seule la cliente le sait. Hypothèse : champs « À compléter » (CA90). Recommandation : une adresse de contact dédiée aux demandes de données, lue régulièrement, avant l'ouverture.
2. **Compte inactif [D2] et prévenance.** Hypothèse : suppression après 24 mois sans connexion, avec un message 30 jours avant. Points à savoir : l'application n'envoie aucun e-mail aujourd'hui (la prévenance est donc une nouvelle fonction) et ne garde pas la date de dernière connexion (CA117). Recommandation : 24 mois, prévenance par e-mail ; sinon la prévenance est impossible, ce qui est à dire clairement dans la page.
3. **Format de l'export [D3].** Hypothèse : fichier JSON en UTF-8, un seul fichier. Autre choix : CSV, plus simple dans un tableur mais ambigu (virgules, retours à la ligne, formules). Recommandation : JSON, qui garde la structure d'un seul fichier ; un CSV des tâches pourra s'ajouter si on le demande.
4. **Journal binaire MySQL [D4].** Hypothèse : 30 jours par défaut (README). Recommandation : le désactiver tant qu'aucune réplication ni restauration à un instant donné n'est utilisée ; sinon le réduire à 7 jours et annoncer « 7 jours au plus ».
5. **Compteurs et jetons [D5].** Hypothèse : purgés au plus tard 24 heures après leur fin (la fenêtre d'inscription dure une heure). Recommandation : 24 heures, annoncées comme telles.
6. **Journaux [D6].** Hypothèse : journaux de l'application 30 jours, sans donnée personnelle (CA119) ; journaux d'accès de l'hébergeur inconnus tant que l'hébergement n'est pas choisi. Recommandation : 30 jours au plus, et choisir un hébergement dont on connaît la durée des journaux d'accès.
7. **Délai de réponse aux demandes [D7].** Hypothèse : un mois, délai que le RGPD prévoit en général (à faire confirmer). Recommandation : annoncer un mois, viser quinze jours.
8. **Âge minimum.** Hypothèse : le service est réservé aux personnes d'au moins 15 ans, mentionné sur la page, sans vérification ni date de naissance collectée. Recommandation : mentionner l'âge choisi après relecture juridique, sans rien collecter.
9. **Sauvegardes [D9].** Aucune aujourd'hui. Hypothèse : si elles sont créées, conservées 30 jours au plus, et CA107 appliqué à la restauration. Recommandation : n'en créer qu'avec cette durée annoncée, et ne pas en faire avant d'avoir choisi l'hébergement.
10. **Hébergement dans l'Union européenne.** Hypothèse : données et sauvegardes dans l'UE. Recommandation : l'exiger au choix de l'hébergeur ; sinon les transferts sont à déclarer (CA128) et à faire relire.
11. **Rectification de l'e-mail.** Aucune fonction de changement d'e-mail (hors périmètre). Hypothèse : sur demande au contact, ou suppression puis nouvelle inscription. Recommandation : l'écrire sur la page.
12. **Fréquence de l'export [D8].** Hypothèse : 5 par heure et par compte, sans mot de passe (la connexion suffit). Recommandation : 5 par heure ; exiger le mot de passe si le vol de jeton inquiète.
13. **Adresse IP des compteurs.** Hypothèse : le compteur d'inscription garde l'IP lisible (README). Recommandation : qu'elle ne soit plus lisible dans le cache (CA120), tout en la déclarant comme donnée traitée (une IP transformée reste une donnée personnelle).
