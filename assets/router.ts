// Routage par history, utilisable avec useSyncExternalStore (subscribe + getRoute).

import { LABEL_MAX_IN_FILTER, toStatus, type TaskStatus } from './types';

export const PATHS = {
  home: '/',
  login: '/connexion',
  register: '/inscription',
  account: '/compte',
  privacy: '/donnees-personnelles',
  labels: '/etiquettes',
  tasks: '/taches',
  newTask: '/taches/nouvelle',
} as const;

export type Route =
  | { name: 'home' }
  | { name: 'login' }
  | { name: 'register' }
  | { name: 'account' }
  | { name: 'privacy' }
  | { name: 'labels' }
  | { name: 'tasks'; status: TaskStatus | null; labels: number[]; page: number }
  | { name: 'new-task' }
  | { name: 'task'; id: number }
  /** /taches/0 ou numéro hors limites : la page existe, la tâche non. */
  | { name: 'missing-task' }
  | { name: 'not-found' };

export function taskPath(id: number): string {
  return `${PATHS.tasks}/${id}`;
}

/**
 * Adresse de la liste. `label` est répété (label=1&label=2) pour rester identique au paramètre de l'API.
 * La forme (status, page) sans étiquette reste acceptée jusqu'à la tâche 11, qui met à jour ses appelants.
 */
export function tasksPath(status: TaskStatus | null, page: number): string;
export function tasksPath(status: TaskStatus | null, labels: readonly number[], page: number): string;
export function tasksPath(status: TaskStatus | null, second: readonly number[] | number, third?: number): string {
  const labels = typeof second === 'number' ? [] : second;
  const page = typeof second === 'number' ? second : (third ?? 1);
  const params = new URLSearchParams();
  if (status !== null) {
    params.set('status', status);
  }
  for (const id of labels) {
    params.append('label', String(id));
  }
  if (page > 1) {
    params.set('page', String(page));
  }
  const query = params.toString();
  return query === '' ? PATHS.tasks : `${PATHS.tasks}?${query}`;
}

// Page invalide (absente, 0, négative, décimale, énorme) : page 1.
function parsePage(value: string | null): number {
  if (value === null || !/^[1-9]\d*$/.test(value)) {
    return 1;
  }
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : 1;
}

// Identifiants valides, sans doublon (ordre gardé), 5 au plus ; le reste est ignoré.
function parseLabelIds(values: string[]): number[] {
  const ids: number[] = [];
  for (const value of values) {
    if (!/^[1-9]\d{0,9}$/.test(value)) {
      continue;
    }
    const id = Number(value);
    if (!ids.includes(id) && ids.length < LABEL_MAX_IN_FILTER) {
      ids.push(id);
    }
  }
  return ids;
}

function parseRoute(pathname: string, search: string): Route {
  switch (pathname) {
    case PATHS.home:
      return { name: 'home' };
    case PATHS.login:
      return { name: 'login' };
    case PATHS.register:
      return { name: 'register' };
    case PATHS.account:
      return { name: 'account' };
    case PATHS.privacy:
      return { name: 'privacy' };
    case PATHS.labels:
      return { name: 'labels' };
    case PATHS.newTask:
      return { name: 'new-task' };
    case PATHS.tasks: {
      const params = new URLSearchParams(search);
      return {
        name: 'tasks',
        status: toStatus(params.get('status')),
        labels: parseLabelIds(params.getAll('label')),
        page: parsePage(params.get('page')),
      };
    }
  }
  const match = /^\/taches\/(\d+)$/.exec(pathname);
  if (match?.[1] === undefined) {
    return { name: 'not-found' };
  }
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? { name: 'task', id } : { name: 'missing-task' };
}

const listeners = new Set<() => void>();
let cachedKey: string | null = null;
let cachedRoute: Route = { name: 'not-found' };

/** Instantané stable : le même objet tant que l'adresse ne change pas. */
export function getRoute(): Route {
  const key = window.location.pathname + window.location.search;
  if (key !== cachedKey) {
    cachedKey = key;
    cachedRoute = parseRoute(window.location.pathname, window.location.search);
  }
  return cachedRoute;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

/** Change d'adresse sans recharger ; replace remplace l'entrée d'historique. */
export function navigate(path: string, options: { replace?: boolean } = {}): void {
  const target = new URL(path, window.location.origin);
  if (target.pathname + target.search === window.location.pathname + window.location.search) {
    // Même adresse : pas de nouvelle entrée d'historique.
  } else if (options.replace === true) {
    window.history.replaceState(null, '', path);
  } else {
    window.history.pushState(null, '', path);
  }
  listeners.forEach((listener) => listener());
}
