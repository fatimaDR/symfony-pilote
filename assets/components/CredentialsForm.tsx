import { useRef, useState, type FormEvent } from 'react';
import type { ApiResult } from '../api';
import { Alert } from './Alert';
import { Field } from './Field';
import { errorsFromFailure, NO_ERRORS, type FormErrors } from './formErrors';
import { useFocusFirstError, useSubmit } from './useSubmit';

interface CredentialsFormProps {
  submitLabel: string;
  passwordAutoComplete: 'current-password' | 'new-password';
  passwordHint?: string;
  initialEmail?: string;
  /** Contrôle fait avant l'envoi : une erreur par champ, rien n'est envoyé s'il y en a. */
  validate: (email: string, password: string) => Record<string, string>;
  send: (email: string, password: string, signal: AbortSignal) => Promise<ApiResult<void>>;
  onSuccess: (email: string) => void;
}

/** Formulaire e-mail et mot de passe, commun à la connexion et à l'inscription. */
export function CredentialsForm({
  submitLabel,
  passwordAutoComplete,
  passwordHint,
  initialEmail = '',
  validate,
  send,
  onSuccess,
}: CredentialsFormProps) {
  const [email, setEmail] = useState(initialEmail);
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
      const missing = validate(email, password);
      if (Object.keys(missing).length > 0) {
        refuse({ fields: missing, general: null }, false);
        return;
      }
      const result = await send(email.trim(), password, signal);
      if (result.kind === 'ok') {
        onSuccess(email.trim());
      } else if (result.kind !== 'aborted') {
        refuse(errorsFromFailure(result, ['email', 'password']), result.kind === 'bad-credentials' || result.kind === 'invalid');
      }
    });
  }

  return (
    <form ref={form} noValidate onSubmit={handleSubmit}>
      {errors.general !== null && <Alert tone="error">{errors.general}</Alert>}
      <Field id="email" label="Adresse e-mail" error={errors.fields.email}>
        {(control) => (
          <input
            {...control}
            type="email"
            name="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        )}
      </Field>
      <Field id="password" label="Mot de passe" hint={passwordHint} error={errors.fields.password}>
        {(control) => (
          <input
            {...control}
            type="password"
            name="password"
            autoComplete={passwordAutoComplete}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
      </Field>
      <button type="submit" className="button" disabled={busy}>
        {busy ? 'Envoi en cours…' : submitLabel}
      </button>
    </form>
  );
}
