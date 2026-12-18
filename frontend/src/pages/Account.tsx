import { useRef, useState, type FormEvent } from 'react';
import { deleteAccount, exportAccount } from '../api';
import { Alert } from '../components/Alert';
import { Field } from '../components/Field';
import { failureMessage, NO_ERRORS, type FormErrors } from '../components/formErrors';
import { Link } from '../components/Link';
import { Page } from '../components/Page';
import { useFocusFirstError, useSubmit } from '../components/useSubmit';
import { navigate, PATHS } from '../router';

const UNSURE_DELETION = {
  error:
    'Une erreur est survenue. Votre compte a peut-être été supprimé : pour le vérifier, reconnectez-vous. Sinon, réessayez.',
  unreachable:
    'Service injoignable. Si la suppression a abouti, votre compte n\'existe plus : pour le vérifier, reconnectez-vous. Sinon, réessayez.',
} as const;

// aria-disabled et non disabled : le bouton garde le focus clavier pendant l'envoi.
export function Account() {
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [attempt, setAttempt] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const { busy, submit } = useSubmit();
  const exporting = useSubmit();
  const [exportNotice, setExportNotice] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  useFocusFirstError(form, attempt);

  function refuse(next: FormErrors, clearPassword: boolean) {
    setErrors(next);
    if (clearPassword) {
      setPassword('');
    }
    setAttempt((value) => value + 1);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors(NO_ERRORS);
    void submit(async (signal) => {
      if (password === '') {
        refuse({ fields: { password: 'Le mot de passe est obligatoire.' }, general: null }, false);
        return;
      }
      const result = await deleteAccount(password, signal);
      switch (result.kind) {
        case 'ok':
          navigate(PATHS.home, { replace: true });
          break;
        case 'aborted':
        case 'session-expired':
          break;
        case 'forbidden':
          refuse({ fields: { password: 'Mot de passe incorrect.' }, general: null }, true);
          break;
        case 'invalid':
          refuse(
            { fields: { password: result.violations.map((violation) => violation.title).join(' ') }, general: null },
            true,
          );
          break;
        case 'error':
        case 'unreachable':
          // La suppression a pu aboutir sans que la réponse nous parvienne.
          refuse({ fields: {}, general: UNSURE_DELETION[result.kind] }, false);
          break;
        default:
          refuse({ fields: {}, general: failureMessage(result) }, false);
      }
    });
  }

  function handleExport() {
    if (exporting.busy) {
      return;
    }
    setExportNotice(null);
    void exporting.submit(async (signal) => {
      const result = await exportAccount(signal);
      switch (result.kind) {
        case 'ok':
          setExportNotice({ tone: 'info', text: 'Le téléchargement de mes-donnees.json a commencé.' });
          break;
        case 'aborted':
        case 'session-expired':
          break;
        default:
          setExportNotice({ tone: 'error', text: failureMessage(result) });
      }
    });
  }

  return (
    <Page title="Mon compte">
      <section aria-labelledby="export-title">
        <h2 id="export-title">Télécharger mes données</h2>
        <p>
          Le fichier mes-donnees.json contient votre e-mail, toutes vos tâches (titre, description, statut, priorité,
          échéance, étiquettes) et toutes vos étiquettes. Le nombre de téléchargements est limité à 5 par heure.
        </p>
        <button
          type="button"
          className="button"
          aria-disabled={exporting.busy ? 'true' : undefined}
          onClick={handleExport}
        >
          {exporting.busy ? 'Téléchargement…' : 'Télécharger mes données'}
        </button>
        {exportNotice !== null && <Alert tone={exportNotice.tone}>{exportNotice.text}</Alert>}
      </section>
      <section aria-labelledby="delete-title">
        <h2 id="delete-title">Supprimer mon compte</h2>
        <p>
          La suppression est immédiate et définitive. Elle efface votre compte, toutes vos tâches, toutes vos étiquettes et
          vos connexions sur tous vos appareils. Rien ne pourra être récupéré.
        </p>
        <p>
          Il ne reste que des compteurs de limitation, sans e-mail ni adresse IP lisibles : ils seront supprimés au
          plus tard 24 heures après la fin de leur fenêtre, une fois la purge planifiée. Aucune sauvegarde ni journal
          binaire n'est tenu. Détails sur la page{' '}
          <Link to={PATHS.privacy}>Données personnelles</Link>.
        </p>
        <form ref={form} noValidate onSubmit={handleSubmit}>
          {errors.general !== null && <Alert tone="error">{errors.general}</Alert>}
          <Field id="password" label="Votre mot de passe, pour confirmer" error={errors.fields.password}>
            {(control) => (
              <input
                {...control}
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            )}
          </Field>
          <button type="submit" className="button button-danger" disabled={busy}>
            {busy ? 'Suppression…' : 'Supprimer définitivement mon compte'}
          </button>
        </form>
      </section>
    </Page>
  );
}
