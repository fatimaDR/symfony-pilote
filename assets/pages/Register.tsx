import { register } from '../api';
import { CredentialsForm } from '../components/CredentialsForm';
import { validateRegistration } from '../components/formErrors';
import { Link } from '../components/Link';
import { Page } from '../components/Page';
import { setRegisteredEmail } from '../components/registration';
import { navigate, PATHS } from '../router';
import { setRequestedPath } from '../session';

export function Register() {
  return (
    <Page title="Inscription">
      <CredentialsForm
        submitLabel="Créer mon compte"
        passwordAutoComplete="new-password"
        passwordHint="Au moins 12 caractères."
        validate={validateRegistration}
        send={register}
        onSuccess={(email) => {
          setRequestedPath(null);
          setRegisteredEmail(email);
          navigate(PATHS.login, { replace: true });
        }}
      />
      <p className="privacy-note">
        Avant de créer votre compte, vous pouvez lire la page{' '}
        <Link to={PATHS.privacy}>Données personnelles</Link> : elle explique quelles données sont conservées, pourquoi et
        pendant combien de temps.
      </p>
      <p className="switch">
        Déjà un compte ? <Link to={PATHS.login}>Se connecter</Link>
      </p>
    </Page>
  );
}
