import { Page } from '../components/Page';

// Ces deux listes reprennent mot pour mot docs/registre-traitements.md (un test les compare).
const PROCESSED_DATA = [
  'Adresse e-mail du compte.',
  'Mot de passe, gardé uniquement sous forme hachée.',
  'Jetons de connexion, gardés uniquement sous forme hachée.',
  'Jeton de session, gardé dans le navigateur et jamais dans un cookie.',
  'Titre, description, statut, priorité et échéance de chaque tâche.',
  'Nom de chaque étiquette, saisi librement, et ses liens avec les tâches.',
  'Adresse IP des demandes d\'inscription et de connexion, gardée sous forme d\'empreinte dans les compteurs de limitation.',
  'Compteurs de limitation des abus, sans adresse IP ni e-mail lisibles.',
  'Journaux de l\'API : classe, code, fichier et ligne des erreurs internes, sans message.',
  'Journaux hors API : l\'adresse de la page demandée peut figurer dans le message d\'erreur.',
  'Fichier d\'export, produit à la demande et envoyé à l\'utilisateur.',
] as const;

const RETENTION = [
  'Compte et tâches : conservés tant que le compte existe.',
  'Suppression du compte : le compte, ses tâches, ses étiquettes et ses jetons sont effacés.',
  'Étiquettes : conservées jusqu\'à leur suppression par l\'utilisateur ou la suppression du compte, sans copie (ni journal binaire, ni sauvegarde).',
  'Jetons de connexion : valables une heure.',
  'Jetons expirés : supprimés à chaque connexion réussie ; une fois la purge planifiée, au plus tard 24 heures après expiration.',
  'Compteurs de limitation : supprimés au plus tard 24 heures après la fin de leur fenêtre, une fois la purge planifiée.',
  'Journaux techniques : 30 jours visés ; suppression non automatique pour l\'instant.',
  'Journal binaire MySQL : aucun, il est désactivé.',
  'Sauvegardes : aucune.',
  'Fichier d\'export : non conservé par le service.',
] as const;

function ToComplete() {
  return <strong className="to-complete">À compléter par la cliente</strong>;
}

export function PersonalData() {
  return (
    <Page title="Données personnelles">
      <p>
        Cette page explique quelles données le service « Mes tâches » traite, pourquoi, et combien de temps il les
        garde. Elle est lisible sans compte.
      </p>

      <section aria-labelledby="controller-title">
        <h2 id="controller-title">Responsable du traitement</h2>
        <ul>
          <li>
            Responsable du traitement : <ToComplete />.
          </li>
          <li>
            Hébergeur : <ToComplete />.
          </li>
          <li>
            Destinataires des données : <ToComplete />.
          </li>
        </ul>
      </section>

      <section aria-labelledby="purposes-title">
        <h2 id="purposes-title">Finalités et base légale</h2>
        <ul>
          <li>Créer votre compte et vous authentifier.</li>
          <li>Vous permettre de gérer vos tâches.</li>
          <li>Vous permettre de récupérer vos données (accès et portabilité).</li>
          <li>Limiter les tentatives d'inscription, de connexion, de suppression de compte et d'export.</li>
          <li>Détecter et corriger les erreurs de l'application.</li>
        </ul>
        <p>
          Base légale retenue : <ToComplete />.
        </p>
      </section>

      <section aria-labelledby="data-title">
        <h2 id="data-title">Données traitées</h2>
        <ul id="donnees">
          {PROCESSED_DATA.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p>
          Le nom d'une étiquette est un texte libre. Évitez d'y écrire des données sensibles (par exemple de santé) ou
          le nom d'une personne : il est enregistré tel que vous le saisissez.
        </p>
        <p>
          Le service ne pose aucun cookie et ne mesure pas son audience. Il ne charge aucune ressource extérieure.
        </p>
      </section>

      <section aria-labelledby="retention-title">
        <h2 id="retention-title">Durées de conservation</h2>
        <ul id="durees">
          {RETENTION.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p>
          La commande de purge est écrite, mais elle n'est pas encore planifiée : tant qu'elle ne tourne pas, les durées
          de 24 heures ci-dessus ne sont pas tenues.
        </p>
      </section>

      <section aria-labelledby="export-title">
        <h2 id="export-title">Télécharger ou supprimer vos données</h2>
        <p>
          Depuis « Mon compte », vous pouvez télécharger un fichier JSON contenant votre adresse e-mail, toutes vos
          tâches et toutes vos étiquettes. Il ne contient ni mot de passe, ni jeton. Le service ne le conserve pas. Les demandes d'export sont
          limitées à 5 par heure et par compte.
        </p>
        <p>
          Toujours depuis « Mon compte », vous pouvez supprimer votre compte : le compte, ses tâches, ses étiquettes et ses jetons sont
          effacés immédiatement. Les compteurs de limitation disparaissent ensuite selon les durées ci-dessus. Aucune
          sauvegarde ni journal binaire n'est tenu.
        </p>
      </section>

      <section aria-labelledby="rights-title">
        <h2 id="rights-title">Vos droits et le contact</h2>
        <p>
          Vous pouvez demander l'accès à vos données, leur rectification, leur effacement, leur portabilité, l'opposition
          et la limitation du traitement. Vous n'avez pas besoin de compte pour le faire. La réponse est donnée dans un
          délai d'un mois.
        </p>
        <p>
          Adresse de contact pour ces demandes : <ToComplete />.
        </p>
        <p>
          Il n'existe pas encore de fonction pour changer l'adresse e-mail : la demande se fait par le contact, ou par
          suppression du compte puis nouvelle inscription.
        </p>
        <p>Vous pouvez aussi déposer une réclamation auprès de la CNIL.</p>
      </section>

      <section aria-labelledby="age-title">
        <h2 id="age-title">Âge minimum</h2>
        <p>
          Le service est réservé aux personnes âgées d'au moins 15 ans. Cet âge n'est pas vérifié et aucune date de
          naissance n'est demandée.
        </p>
      </section>
    </Page>
  );
}
