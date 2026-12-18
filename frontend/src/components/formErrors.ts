// Messages d'erreur : textes de l'interface et violations de l'API, jamais un corps brut.

import type { ApiFailure } from '../api';
import { formatDelay } from './labels';

export interface FormErrors {
  /** Erreur par nom de champ. */
  fields: Record<string, string>;
  /** Erreur qui ne concerne aucun champ connu, affichée en haut du formulaire. */
  general: string | null;
}

export const NO_ERRORS: FormErrors = { fields: {}, general: null };

export function failureMessage(failure: ApiFailure): string {
  switch (failure.kind) {
    case 'bad-credentials':
      return 'Identifiants incorrects.';
    case 'session-expired':
      return 'Votre session a expiré. Reconnectez-vous pour continuer.';
    case 'forbidden':
      return 'Mot de passe incorrect.';
    case 'not-found':
      return 'Tâche introuvable.';
    case 'invalid':
      return 'Les données envoyées sont invalides.';
    case 'rate-limited':
      return failure.retryAfter === null
        ? 'Trop de tentatives. Réessayez dans quelques instants.'
        : `Trop de tentatives. Réessayez dans ${formatDelay(failure.retryAfter)}.`;
    case 'unreachable':
      return 'Service injoignable, réessayez.';
    case 'aborted':
    case 'error':
      return 'Une erreur est survenue. Réessayez dans un moment.';
  }
}

/** Place chaque violation près de son champ ; les autres vont en haut. */
export function errorsFromFailure(failure: ApiFailure, knownFields: readonly string[]): FormErrors {
  if (failure.kind !== 'invalid') {
    return { fields: {}, general: failureMessage(failure) };
  }
  const fields: Record<string, string> = {};
  const general: string[] = [];
  for (const violation of failure.violations) {
    if (knownFields.includes(violation.propertyPath)) {
      const previous = fields[violation.propertyPath];
      fields[violation.propertyPath] =
        previous === undefined ? violation.title : `${previous} ${violation.title}`;
    } else {
      general.push(violation.title);
    }
  }
  return { fields, general: general.length > 0 ? general.join(' ') : null };
}

/** Textes de RegisterInput.php : l'API ne renvoie pas de violations à la connexion. */
export function validateLogin(email: string, password: string): Record<string, string> {
  const fields: Record<string, string> = {};
  if (email.trim() === '') {
    fields.email = "L'e-mail est obligatoire.";
  }
  if (password === '') {
    fields.password = 'Le mot de passe est obligatoire.';
  }
  return fields;
}

/** Inscription : mêmes textes que RegisterInput.php, pour montrer toutes les erreurs ensemble. */
export function validateRegistration(email: string, password: string): Record<string, string> {
  const fields = validateLogin(email, password);
  if (password !== '' && [...password].length < 12) {
    fields.password = 'Le mot de passe doit contenir au moins 12 caractères.';
  }
  return fields;
}
