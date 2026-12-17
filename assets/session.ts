// Session : jeton et heure d'expiration dans sessionStorage, copie en mémoire.
// Utilisable avec useSyncExternalStore (subscribe + getSession / getNotice).

const STORAGE_KEY = 'pilote.session';

export interface Session {
  token: string;
  /** Heure d'expiration en millisecondes (Date.now()). */
  expiresAt: number;
}

/** Message à afficher une fois sur la page de connexion ou l'accueil. */
export type SessionNotice = 'expired' | 'deleted';

const listeners = new Set<() => void>();
let current: Session | null = readStored();
let notice: SessionNotice | null = null;
let requestedPath: string | null = null;

function getStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null; // stockage bloqué par le navigateur
  }
}

function parseSession(raw: string): Session | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === 'object' &&
      value !== null &&
      'token' in value &&
      'expiresAt' in value &&
      typeof value.token === 'string' &&
      value.token !== '' &&
      typeof value.expiresAt === 'number' &&
      Number.isFinite(value.expiresAt)
    ) {
      return { token: value.token, expiresAt: value.expiresAt };
    }
  } catch {
    // JSON illisible : traité comme absent
  }
  return null;
}

// Lit le stockage ; une valeur illisible ou expirée est effacée.
function readStored(): Session | null {
  const storage = getStorage();
  if (storage === null) {
    return null;
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    const session = parseSession(raw);
    if (session !== null && session.expiresAt > Date.now()) {
      return session;
    }
    storage.removeItem(STORAGE_KEY);
  } catch {
    // stockage inutilisable : on continue sans lui
  }
  return null;
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Instantané stable : le même objet tant que la session ne change pas. */
export function getSession(): Session | null {
  return current;
}

export function saveSession(token: string, expiresInSeconds: number): void {
  current = { token, expiresAt: Date.now() + expiresInSeconds * 1000 };
  notice = null;
  try {
    getStorage()?.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // la session reste en mémoire, sans survivre au rechargement
  }
  emit();
}

/** Efface la session (déconnexion, expiration, compte supprimé). */
export function clearSession(reason?: SessionNotice): void {
  current = null;
  notice = reason ?? null;
  try {
    getStorage()?.removeItem(STORAGE_KEY);
  } catch {
    // rien à faire
  }
  emit();
}

/** Réponse 401 : n'efface que si ce jeton est encore celui de la session. */
export function expireSession(token: string): void {
  if (current?.token === token) {
    clearSession('expired');
  }
}

/** Relit le stockage (à appeler sur pageshow après restauration d'une page). */
export function syncSession(): void {
  const stored = readStored();
  if (stored?.token !== current?.token || stored?.expiresAt !== current?.expiresAt) {
    current = stored;
    emit();
  }
}

export function getNotice(): SessionNotice | null {
  return notice;
}

export function clearNotice(): void {
  if (notice !== null) {
    notice = null;
    emit();
  }
}

/** Garde en mémoire l'adresse demandée avant la connexion (jamais dans l'URL). */
export function setRequestedPath(path: string): void {
  requestedPath = path;
}

/** Rend l'adresse gardée et l'oublie. */
export function takeRequestedPath(): string | null {
  const path = requestedPath;
  requestedPath = null;
  return path;
}
