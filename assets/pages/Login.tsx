import { useState } from 'react';
import { login } from '../api';
import { Alert } from '../components/Alert';
import { CredentialsForm } from '../components/CredentialsForm';
import { validateLogin } from '../components/formErrors';
import { Link } from '../components/Link';
import { Page } from '../components/Page';
import { takeRegisteredEmail } from '../components/registration';
import { useNoticeOnce } from '../components/useNotice';
import { PATHS } from '../router';

export function Login() {
  const [registeredEmail] = useState(takeRegisteredEmail);
  const expired = useNoticeOnce('expired');
  return (
    <Page title="Connexion">
      {expired && <Alert tone="info">Votre session a expiré. Reconnectez-vous pour continuer.</Alert>}
      {registeredEmail !== null && (
        <Alert tone="info">Votre compte est créé. Vous pouvez maintenant vous connecter.</Alert>
      )}
      <CredentialsForm
        submitLabel="Se connecter"
        passwordAutoComplete="current-password"
        initialEmail={registeredEmail ?? ''}
        validate={validateLogin}
        send={login}
        // La session enregistrée fait réagir l'application, qui change d'écran.
        onSuccess={() => undefined}
      />
      <p className="switch">
        Pas encore de compte ? <Link to={PATHS.register}>Créer un compte</Link>
      </p>
    </Page>
  );
}
