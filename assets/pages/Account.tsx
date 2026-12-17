import { useRef, useState, type FormEvent } from 'react';
import { deleteAccount } from '../api';
import { Alert } from '../components/Alert';
import { Field } from '../components/Field';
import { failureMessage, NO_ERRORS, type FormErrors } from '../components/formErrors';
import { Page } from '../components/Page';
import { useFocusFirstError, useSubmit } from '../components/useSubmit';
import { navigate, PATHS } from '../router';

const UNSURE_DELETION = {
  error:
    'Une erreur est survenue. Votre compte a peut-être été supprimé : pour le vérifier, reconnectez-vous. Sinon, réessayez.',
  unreachable:
    'Service injoignable. Si la suppression a abouti, votre compte n\'existe plus : pour le vérifier, reconnectez-vous. Sinon, réessayez.',
} as const;

export function Account() {
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [attempt, setAttempt] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const { busy, submit } = useSubmit();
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

  return (
    <Page title="Mon compte">
      <section aria-labelledby="delete-title">
        <h2 id="delete-title">Supprimer mon compte</h2>
        <p>
          La suppression est immédiate et définitive. Elle efface votre compte, toutes vos tâches et vos connexions sur
          tous vos appareils. Rien ne pourra être récupéré.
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
