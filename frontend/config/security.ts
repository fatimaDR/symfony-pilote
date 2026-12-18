// Module pur (aucun import de Vite) : adresse de l'API et en-têtes de sécurité (ADR 007).

export const DEFAULT_API_ORIGIN = 'http://127.0.0.1:8000';

function invalidApiUrl(reason: string): Error {
  return new Error(`VITE_API_URL ${reason}. Exemple : VITE_API_URL=${DEFAULT_API_ORIGIN}`);
}

/** Valide `VITE_API_URL` et rend l'origine. `undefined` : valeur par défaut ; vide ou invalide : erreur. */
export function readApiOrigin(raw: string | undefined): string {
  if (raw === undefined) {
    return DEFAULT_API_ORIGIN;
  }
  if (raw.trim() === '') {
    throw invalidApiUrl('est vide');
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw invalidApiUrl('est mal formée');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw invalidApiUrl('doit commencer par http:// ou https://');
  }
  // Origine exacte : ni chemin, ni requête, ni fragment, ni identifiants.
  if (raw !== url.origin) {
    throw invalidApiUrl(`doit être une origine exacte (${url.origin}), sans chemin ni barre finale`);
  }
  return url.origin;
}

export type HeaderMode = 'strict' | 'dev';

/** En-têtes de la page. Le mode `dev` n'assouplit que `style-src` (CSS injecté par Vite). */
export function securityHeaders(apiOrigin: string, mode: HeaderMode): Record<string, string> {
  const styleSrc = mode === 'dev' ? "'self' 'unsafe-inline'" : "'self'";
  const csp = [
    "default-src 'none'",
    "script-src 'self'",
    `style-src ${styleSrc}`,
    `connect-src 'self' ${apiOrigin}`,
    "img-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
  };
}
