# Registre des traitements de données personnelles

Date de rédaction : 2026-12-17. Statut : brouillon, à compléter et à relire.

> **Ce document n'est pas un avis juridique.** Il doit être relu par une personne compétente (juriste ou délégué à la protection des données) avant l'ouverture au public. La cliente le tient à jour.

Les exemples de ce document sont fictifs (`example.com`). Tout ce que seule la cliente peut fournir est marqué « À compléter par la cliente ».

## Responsable et contact

- Responsable du traitement : À compléter par la cliente.
- Adresse de contact pour les demandes de données : À compléter par la cliente.
- Hébergeur : À compléter par la cliente (non choisi à la date de rédaction).

## Traitements

| Traitement | Finalité | Base légale | Données | Personnes concernées | Destinataires | Durée | Mesures de sécurité | Transferts hors UE |
|---|---|---|---|---|---|---|---|---|
| Comptes et connexion | Créer le compte et authentifier l'utilisateur | À compléter par la cliente | Adresse e-mail ; mot de passe haché ; jetons de connexion hachés ; jeton de session gardé dans le navigateur | Utilisateurs inscrits | À compléter par la cliente (hébergeur) | Voir « Durées de conservation » | Mots de passe et jetons hachés ; accès protégé par jeton ; HTTPS avant l'ouverture au public (lot 2) | À compléter par la cliente |
| Tâches | Permettre à l'utilisateur de gérer ses tâches | À compléter par la cliente | Titre, description, statut, priorité, échéance, étiquettes attachées (nom saisi librement) | Utilisateurs inscrits | À compléter par la cliente (hébergeur) | Tant que le compte existe ; supprimées avec le compte | Chaque utilisateur ne lit que ses propres tâches | À compléter par la cliente |
| Export des données | Permettre à l'utilisateur de récupérer ses données (accès et portabilité) | À compléter par la cliente | Adresse e-mail, tâches et étiquettes de l'utilisateur, dans un fichier JSON | Utilisateurs inscrits | Le seul utilisateur qui demande son export | Fichier envoyé à l'utilisateur, non conservé par le service | Accès réservé à l'utilisateur connecté ; 5 demandes par heure et par compte ; réponse non mise en cache | À compléter par la cliente |
| Limitation des abus (compteurs) | Limiter les tentatives d'inscription, de connexion, de suppression de compte et d'export | À compléter par la cliente | Nombre de tentatives par fenêtre de temps ; adresse IP des inscriptions et des connexions, gardée sous forme d'empreinte | Personnes qui tentent une inscription, une connexion, une suppression ou un export | À compléter par la cliente (hébergeur) | 24 heures au plus après la fin de la fenêtre, une fois la purge planifiée. La purge est écrite, pas encore planifiée (lot 2) | Empreinte ou identifiant de compte, jamais l'IP ni l'e-mail lisibles | À compléter par la cliente |
| Journaux de l'application | Détecter et corriger les erreurs | À compléter par la cliente | Erreurs internes de l'API : classe, code, fichier, ligne, sans message. Hors API : message de l'exception | Personnes dont la requête provoque une erreur | À compléter par la cliente (hébergeur) | 30 jours visés ; suppression non automatique pour l'instant ; durée chez l'hébergeur à établir | Pas de message dans les lignes de l'API ; hors API, le chemin demandé peut figurer dans la ligne | À compléter par la cliente |
| Journal binaire MySQL | Aucune (désactivé) | Sans objet | Aucune copie des lignes supprimées | Sans objet | Sans objet | Aucun : le journal est désactivé dans `compose.yaml` | Sans objet | Sans objet |
| Sauvegardes | Aucune à ce jour | Sans objet | Aucune | Sans objet | Sans objet | Aucune | Sans objet | Sans objet |

## Données traitées

- Adresse e-mail du compte.
- Mot de passe, gardé uniquement sous forme hachée.
- Jetons de connexion, gardés uniquement sous forme hachée.
- Jeton de session, gardé dans le navigateur et jamais dans un cookie.
- Titre, description, statut, priorité et échéance de chaque tâche.
- Nom de chaque étiquette, saisi librement, et ses liens avec les tâches.
- Adresse IP des demandes d'inscription et de connexion, gardée sous forme d'empreinte dans les compteurs de limitation.
- Compteurs de limitation des abus, sans adresse IP ni e-mail lisibles.
- Journaux de l'API : classe, code, fichier et ligne des erreurs internes, sans message.
- Journaux hors API : l'adresse de la page demandée peut figurer dans le message d'erreur.
- Fichier d'export, produit à la demande et envoyé à l'utilisateur.

## Durées de conservation

- Compte et tâches : conservés tant que le compte existe.
- Suppression du compte : le compte, ses tâches, ses étiquettes et ses jetons sont effacés.
- Étiquettes : conservées jusqu'à leur suppression par l'utilisateur ou la suppression du compte, sans copie (ni journal binaire, ni sauvegarde).
- Jetons de connexion : valables une heure.
- Jetons expirés : supprimés à chaque connexion réussie ; une fois la purge planifiée, au plus tard 24 heures après expiration.
- Compteurs de limitation : supprimés au plus tard 24 heures après la fin de leur fenêtre, une fois la purge planifiée.
- Journaux techniques : 30 jours visés ; suppression non automatique pour l'instant.
- Journal binaire MySQL : aucun, il est désactivé.
- Sauvegardes : aucune.
- Fichier d'export : non conservé par le service.

## Point d'état à la date de rédaction

La commande `app:purge-expired` est écrite : elle supprime les jetons expirés et élague les compteurs expirés. Elle n'est pas planifiée. Son exécution toutes les heures est prévue au lot 2, chez l'hébergeur. Tant qu'elle ne tourne pas, les durées de 24 heures ci-dessus ne sont pas tenues. La suppression automatique des journaux de 30 jours n'est pas encore prévue. Les mesures du lot 1 (export, IP hachée, journaux de l'API sans message) sont dans le code. Les mesures de l'ouverture au public (HTTPS, production, en-têtes) relèvent du lot 2.

## Droits des personnes et contact

Les personnes peuvent demander l'accès à leurs données, leur rectification, leur effacement, leur portabilité, l'opposition et la limitation du traitement. Les demandes se font à : À compléter par la cliente. La réponse est donnée dans un délai d'un mois. Toute personne peut aussi déposer une réclamation auprès de la CNIL.

Il n'existe pas encore de fonction pour changer l'adresse e-mail : la demande se fait par le contact, ou par suppression du compte puis nouvelle inscription.

Le service est réservé aux personnes âgées d'au moins 15 ans. Cet âge n'est pas vérifié et aucune date de naissance n'est demandée.
