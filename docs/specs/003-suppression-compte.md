# 003 - Suppression de compte

Statut : validée par la cliente le 2026-12-17, avec les recommandations de la section 5 (la question 7 reste ouverte).

## 1. Contexte

Les spécifications 001 et 002 permettent de créer un compte, de se connecter et de se déconnecter, mais pas de quitter le service : un compte et ses tâches restent indéfiniment. La cliente demande qu'un utilisateur puisse supprimer son compte et toutes ses données. Cette fonction est une première étape vers le respect des données personnelles ; elle ne constitue pas, à elle seule, une conformité complète au RGPD (voir sections 4 et 5).

## 2. Stories

- **S10** - En tant qu'utilisateur connecté, je veux supprimer mon compte et toutes mes données afin de quitter le service sans laisser d'informations me concernant.
- **S11** - En tant qu'ancien utilisateur, je veux pouvoir me réinscrire plus tard avec la même adresse e-mail afin de revenir sur le service si je change d'avis.

## 3. Critères d'acceptation

Hypothèses retenues (voir section 5) : l'utilisateur doit redonner son mot de passe pour confirmer ; la suppression est immédiate et définitive ; toutes les connexions du compte sont fermées ; l'e-mail peut resservir immédiatement ; les essais de mot de passe à la confirmation sont limités.

**Suppression (S10)**
- CA37. Étant donné un utilisateur connecté qui fournit son bon mot de passe, quand il demande la suppression de son compte, alors la demande réussit, sans renvoyer de données, et le compte n'existe plus.
- CA38. Étant donné un compte supprimé, quand on cherche ses tâches (liste, consultation, y compris par leur ancien identifiant), alors aucune de ses tâches n'existe plus et aucune donnée le concernant (compte, tâches, connexions) n'est conservée.
- CA39. Étant donné un compte supprimé, quand son ancien titulaire tente de se connecter avec ses anciens identifiants, alors l'accès est refusé avec le même message que pour des identifiants erronés (CA5).
- CA40. Étant donné un utilisateur sans tâche (liste vide), quand il supprime son compte, alors la suppression réussit comme en CA37.
- CA41. Étant donné un utilisateur connecté sur plusieurs appareils (plusieurs connexions), quand il supprime son compte, alors toutes ses connexions cessent de fonctionner, y compris celles des autres appareils ; elles sont refusées comme en CA6.

**Confirmation et données invalides (S10)**
- CA42. Étant donné un utilisateur connecté, quand il demande la suppression avec un mauvais mot de passe, alors la demande est refusée, le compte, les tâches et les connexions restent inchangés, et la réponse ne dit rien de plus que « mot de passe incorrect ».
- CA43. Étant donné un mot de passe absent, vide ou d'un type invalide, ou une demande illisible, quand il demande la suppression, alors elle est refusée, rien n'est supprimé et, si la demande est lisible, le champ en erreur est indiqué.
- CA44. Étant donné un utilisateur ayant échoué plusieurs fois à confirmer son mot de passe (seuil à fixer, voir question 5), quand il réessaie, alors il est refusé même avec le bon mot de passe, la réponse indique dans combien de temps réessayer, et rien n'est supprimé. Après ce délai, il peut réessayer.

**Accès et données d'autrui (S10)**
- CA45. Étant donné un utilisateur non connecté, ou dont la connexion est absente, expirée, fermée, inconnue ou mal formée, quand il demande la suppression d'un compte, alors l'accès est refusé comme en CA6 et rien n'est supprimé, même avec un mot de passe correct.
- CA46. Étant donné deux utilisateurs, quand l'un supprime son compte, alors le compte, les tâches et les connexions de l'autre sont inchangés (CA13 reste vrai). Aucune demande ne permet de supprimer le compte d'un autre utilisateur, même en connaissant son mot de passe.

**Réinscription (S11)**
- CA47. Étant donné un compte supprimé, quand son ancien titulaire s'inscrit avec le même e-mail et un mot de passe conforme, alors l'inscription réussit comme en CA1 (sous réserve de la limite de CA31), et le nouveau compte ne contient aucune ancienne tâche.
- CA48. Étant donné un compte supprimé, quand un autre visiteur s'inscrit avec ce même e-mail, alors il obtient un compte vierge et n'accède à aucune donnée de l'ancien compte.
- CA49. Étant donné un e-mail dont le compte n'a pas été supprimé (par exemple après un refus CA42), quand un visiteur s'inscrit avec cet e-mail, alors l'inscription est refusée comme en CA2.

## 4. Hors périmètre

- Export ou téléchargement des données avant suppression.
- Suppression partielle (garder le compte, effacer seulement les tâches), anonymisation à la place de la suppression.
- Délai de réflexion, annulation ou récupération d'un compte supprimé (suppression définitive, comme CA17 pour les tâches).
- E-mail ou notification de confirmation de suppression (pas de confirmation d'e-mail, voir 001).
- Changement de mot de passe, mot de passe oublié, modification de l'e-mail.
- Suppression d'un compte par un administrateur, interface d'administration, rôles.
- Effacement dans les sauvegardes, journaux d'exploitation et autres copies hors du service : à traiter avec l'équipe technique (voir question 6).
- Autres obligations du RGPD (information des utilisateurs, base légale, durée de conservation, registre, droit d'accès et de rectification).
- Interface web ou mobile.

## 5. Questions ouvertes

Tranchées par la cliente le 2026-12-17 : les recommandations 1 à 6 et 8 sont retenues, la question 7 reste ouverte.

1. **Confirmation par mot de passe.** Hypothèse : l'utilisateur redonne son mot de passe (CA37, CA42). Cela protège contre une connexion volée ou laissée ouverte sur un appareil partagé. Autre choix : une connexion valide suffit. Recommandation : exiger le mot de passe, l'action étant irréversible.
2. **Immédiate et définitive, ou avec délai.** Hypothèse : tout est effacé tout de suite, sans retour possible. Autre choix : délai de grâce (par exemple 30 jours) pendant lequel l'utilisateur peut annuler, mais les données restent conservées entre-temps. Recommandation : suppression immédiate, plus simple et conforme à la demande « supprimer toutes ses données ».
3. **Autres connexions ouvertes.** Hypothèse : toutes les connexions du compte sont fermées (CA41). Autre choix : seule la connexion utilisée, ce qui laisserait des appareils connectés à un compte inexistant. Recommandation : tout fermer.
4. **Réutilisation de l'e-mail.** Hypothèse : l'adresse peut resservir tout de suite, pour l'ancien titulaire ou un autre visiteur (CA47, CA48). Autre choix : la bloquer un temps ou définitivement. Recommandation : la libérer immédiatement, sans conserver de liste d'adresses supprimées, ce qui irait contre l'effacement.
5. **Limite des essais de mot de passe.** Hypothèse : les échecs à la confirmation sont limités (CA44), pour qu'une connexion volée ne serve pas à deviner le mot de passe. Le seuil et le délai sont à fixer ; recommandation : même règle que la connexion (5 échecs par minute).
6. **Sauvegardes et journaux.** Les copies de sauvegarde et les journaux peuvent contenir des données du compte supprimé. Hypothèse : le pilote n'utilise que des comptes fictifs et ce point est hors périmètre. Recommandation : le faire traiter par l'architecte avant l'ouverture à de vrais utilisateurs, avec une durée de conservation annoncée.
7. **Pilote ou public.** Cette fonction ne rend pas le service conforme au RGPD (voir section 4). Faut-il planifier les autres points (information des utilisateurs, export, durée de conservation) avant l'ouverture au public ?
8. **Réponse en cas de mauvais mot de passe.** Hypothèse : un mauvais mot de passe donne un refus distinct de « non connecté » (CA42 et CA45), ce qui ne révèle rien puisque l'utilisateur est déjà connecté. À confirmer.
