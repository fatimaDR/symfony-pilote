// Routage par history, utilisable avec useSyncExternalStore (subscribe + getRoute).

import { toStatus, type TaskStatus } from './types';

export const PATHS = {
  home: '/',
  login: '/connexion',
  register: '/inscription',
  account: '/compte',
  tasks: '/taches',
  newTask: '/taches/nouvelle',
} as const;

export type Route =
  | { name: 'home' }
  | { name: 'login' }
  | { name: 'register' }
  | { name: 'account' }
  | { name: 'tasks'; status: TaskStatus | null; page: number }
  | { name: 'new-task' }
  | { name: 'task'; id: number }
  | { name: 'not-found' };

export function taskPath(id: number): string {
  return `${PATHS.tasks}/${id}`;
}

export function tasksPath(status: TaskStatus | null, page: number): string {
  const params = new URLSearchParams();
  if (status !== null) {
    params.set('status', status);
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
    case PATHS.newTask:
      return { name: 'new-task' };
    case PATHS.tasks: {
      const params = new URLSearchParams(search);
      return {
        name: 'tasks',
        status: toStatus(params.get('status')),
        page: parsePage(params.get('page')),
      };
    }
  }
  const match = /^\/taches\/([1-9]\d*)$/.exec(pathname);
  const id = match?.[1] === undefined ? NaN : Number(match[1]);
  return Number.isSafeInteger(id) ? { name: 'task', id } : { name: 'not-found' };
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
  if (options.replace === true) {
    window.history.replaceState(null, '', path);
  } else {
    window.history.pushState(null, '', path);
  }
  listeners.forEach((listener) => listener());
}
