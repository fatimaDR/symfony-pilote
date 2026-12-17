// E-mail de l'inscription réussie, gardé en mémoire pour préremplir la connexion
// (jamais dans l'adresse).

let registeredEmail: string | null = null;

export function setRegisteredEmail(email: string): void {
  registeredEmail = email;
}

/** Rend l'e-mail gardé et l'oublie. */
export function takeRegisteredEmail(): string | null {
  const email = registeredEmail;
  registeredEmail = null;
  return email;
}
