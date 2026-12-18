// Client HTTP : seul point d'appel à fetch. Aucun corps brut ni jeton dans un
// message ou la console.

import { blockRequestedPath, clearSession, expireSession, getSession, saveSession } from './session';
import {
  TASK_PRIORITIES,
  toStatus,
  type Label,
  type LabelSummary,
  type Task,
  type TaskInput,
  type TaskPage,
  type TaskStatus,
  type Violation,
} from './types';

export type ApiFailure =
  /** 401 sans jeton envoyé (connexion). */
  | { kind: 'bad-credentials' }
  /** 401 avec jeton : la session a été effacée si ce jeton était encore le sien. */
  | { kind: 'session-expired' }
  /** 403 (mot de passe incorrect à la suppression du compte). */
  | { kind: 'forbidden' }
  | { kind: 'not-found' }
  | { kind: 'invalid'; violations: Violation[] }
  /** 429 ; retryAfter en secondes, null si absent ou illisible. */
  | { kind: 'rate-limited'; retryAfter: number | null }
  /** fetch a échoué (réseau coupé, serveur injoignable). */
  | { kind: 'unreachable' }
  /** Requête annulée par l'appelant. */
  | { kind: 'aborted' }
  /** 500, autre statut ou réponse imprévue. */
  | { kind: 'error' };

export type ApiResult<T> = { kind: 'ok'; data: T } | ApiFailure;

interface RequestOptions {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  token?: string;
  signal?: AbortSignal;
  keepalive?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Les lecteurs lèvent une erreur si la réponse n'a pas la forme du contrat.
function invalidResponse(): never {
  throw new Error('Unexpected API response');
}

async function readJson(response: Response): Promise<unknown> {
  return response.json();
}

async function readNothing(): Promise<void> {
  // 204 : pas de corps à lire
}

function toLabel(value: unknown): Label {
  if (isRecord(value) && typeof value.id === 'number' && typeof value.name === 'string') {
    return { id: value.id, name: value.name };
  }
  return invalidResponse();
}

function toLabelSummary(value: unknown): LabelSummary {
  if (isRecord(value) && typeof value.id === 'number' && typeof value.name === 'string' && typeof value.taskCount === 'number') {
    return { id: value.id, name: value.name, taskCount: value.taskCount };
  }
  return invalidResponse();
}

function toLabelList(value: unknown): LabelSummary[] {
  if (isRecord(value) && Array.isArray(value.items)) {
    return value.items.map(toLabelSummary);
  }
  return invalidResponse();
}

function toTask(value: unknown): Task {
  if (isRecord(value)) {
    const { id, title, description, status, priority, dueDate, labels } = value;
    const knownStatus = toStatus(status);
    const knownPriority = TASK_PRIORITIES.find((p) => p === priority);
    if (
      typeof id === 'number' &&
      typeof title === 'string' &&
      (description === null || typeof description === 'string') &&
      knownStatus !== null &&
      knownPriority !== undefined &&
      (dueDate === null || typeof dueDate === 'string') &&
      Array.isArray(labels)
    ) {
      return {
        id,
        title,
        description,
        status: knownStatus,
        priority: knownPriority,
        dueDate,
        labels: labels.map(toLabel),
      };
    }
  }
  return invalidResponse();
}

function toTaskPage(value: unknown): TaskPage {
  if (isRecord(value)) {
    const { items, page, perPage, total } = value;
    if (
      Array.isArray(items) &&
      typeof page === 'number' &&
      typeof perPage === 'number' &&
      typeof total === 'number'
    ) {
      return { items: items.map(toTask), page, perPage, total };
    }
  }
  return invalidResponse();
}

function toViolations(value: unknown): Violation[] {
  if (isRecord(value) && Array.isArray(value.violations) && value.violations.length > 0) {
    return value.violations.map((item: unknown) => {
      if (isRecord(item) && typeof item.propertyPath === 'string' && typeof item.title === 'string') {
        return { propertyPath: item.propertyPath, title: item.title };
      }
      return invalidResponse();
    });
  }
  return invalidResponse();
}

function toLogin(value: unknown): { token: string; expiresIn: number } {
  if (
    isRecord(value) &&
    typeof value.token === 'string' &&
    value.token !== '' &&
    typeof value.expiresIn === 'number' &&
    value.expiresIn > 0
  ) {
    return { token: value.token, expiresIn: value.expiresIn };
  }
  return invalidResponse();
}

// Retry-After en secondes entières ; tout le reste (date HTTP, texte) donne null.
function readRetryAfter(response: Response): number | null {
  const value = response.headers.get('Retry-After')?.trim();
  if (value === undefined || !/^\d{1,9}$/.test(value)) {
    return null;
  }
  return Number(value);
}

async function interpret<T>(
  response: Response,
  token: string | undefined,
  read: (response: Response) => Promise<T>,
): Promise<ApiResult<T>> {
  if (response.ok) {
    return { kind: 'ok', data: await read(response) };
  }
  switch (response.status) {
    case 401:
      if (token === undefined) {
        return { kind: 'bad-credentials' };
      }
      expireSession(token);
      return { kind: 'session-expired' };
    case 403:
      return { kind: 'forbidden' };
    case 404:
      return { kind: 'not-found' };
    // 409 (doublon, maximum atteint) : même forme que 422, avec une violation sur `name`.
    case 409:
    case 422:
      return { kind: 'invalid', violations: toViolations(await readJson(response)) };
    case 429:
      return { kind: 'rate-limited', retryAfter: readRetryAfter(response) };
    default:
      return { kind: 'error' };
  }
}

async function request<T>(
  options: RequestOptions,
  read: (response: Response) => Promise<T>,
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.token !== undefined) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(__API_ORIGIN__ + options.path, {
      method: options.method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: 'no-store',
      signal: options.signal,
      keepalive: options.keepalive,
      credentials: 'omit',
    });
  } catch {
    return options.signal?.aborted === true ? { kind: 'aborted' } : { kind: 'unreachable' };
  }

  try {
    return await interpret(response, options.token, read);
  } catch {
    return options.signal?.aborted === true ? { kind: 'aborted' } : { kind: 'error' };
  }
}

// Requête avec le jeton de la session ; sans session, aucun appel n'est fait.
async function authed<T>(
  options: Omit<RequestOptions, 'token'>,
  read: (response: Response) => Promise<T>,
): Promise<ApiResult<T>> {
  const session = getSession();
  if (session === null) {
    return { kind: 'session-expired' };
  }
  return request({ ...options, token: session.token }, read);
}

export function register(
  email: string,
  password: string,
  signal?: AbortSignal,
): Promise<ApiResult<void>> {
  return request({ method: 'POST', path: '/api/register', body: { email, password }, signal }, readNothing);
}

/** En cas de succès, la session est enregistrée. */
export async function login(
  email: string,
  password: string,
  signal?: AbortSignal,
): Promise<ApiResult<void>> {
  const result = await request(
    { method: 'POST', path: '/api/login', body: { email, password }, signal },
    async (response) => toLogin(await readJson(response)),
  );
  if (result.kind !== 'ok') {
    return result;
  }
  saveSession(result.data.token, result.data.expiresIn);
  return { kind: 'ok', data: undefined };
}

/** Efface la session d'abord, puis prévient l'API sans attendre ; l'échec est ignoré. */
export function logout(): void {
  const session = getSession();
  clearSession();
  blockRequestedPath();
  if (session !== null) {
    // keepalive : la requête part même si la page est quittée aussitôt.
    void request({ method: 'POST', path: '/api/logout', token: session.token, keepalive: true }, readNothing);
  }
}

export function listTasks(
  filter: { status: TaskStatus | null; page: number; labels?: readonly number[] },
  signal?: AbortSignal,
): Promise<ApiResult<TaskPage>> {
  const params = new URLSearchParams({ page: String(filter.page) });
  if (filter.status !== null) {
    params.set('status', filter.status);
  }
  // Paramètre répété (label=1&label=2), jamais label[] : l'API le refuse.
  for (const id of filter.labels ?? []) {
    params.append('label', String(id));
  }
  return authed(
    { method: 'GET', path: `/api/tasks?${params.toString()}`, signal },
    async (response) => toTaskPage(await readJson(response)),
  );
}

export function getTask(id: number, signal?: AbortSignal): Promise<ApiResult<Task>> {
  return authed({ method: 'GET', path: `/api/tasks/${id}`, signal }, async (response) =>
    toTask(await readJson(response)),
  );
}

export function createTask(input: TaskInput, signal?: AbortSignal): Promise<ApiResult<Task>> {
  return authed({ method: 'POST', path: '/api/tasks', body: input, signal }, async (response) =>
    toTask(await readJson(response)),
  );
}

export function updateTask(
  id: number,
  input: TaskInput,
  signal?: AbortSignal,
): Promise<ApiResult<Task>> {
  return authed({ method: 'PATCH', path: `/api/tasks/${id}`, body: input, signal }, async (response) =>
    toTask(await readJson(response)),
  );
}

export function deleteTask(id: number, signal?: AbortSignal): Promise<ApiResult<void>> {
  return authed({ method: 'DELETE', path: `/api/tasks/${id}`, signal }, readNothing);
}

export function listLabels(signal?: AbortSignal): Promise<ApiResult<LabelSummary[]>> {
  return authed({ method: 'GET', path: '/api/labels', signal }, async (response) =>
    toLabelList(await readJson(response)),
  );
}

/** 409 (doublon ou maximum de 50) et 422 : `invalid`, avec une violation sur `name`. */
export function createLabel(name: string, signal?: AbortSignal): Promise<ApiResult<LabelSummary>> {
  return authed({ method: 'POST', path: '/api/labels', body: { name }, signal }, async (response) =>
    toLabelSummary(await readJson(response)),
  );
}

export function renameLabel(id: number, name: string, signal?: AbortSignal): Promise<ApiResult<LabelSummary>> {
  return authed({ method: 'PATCH', path: '/api/labels/' + id, body: { name }, signal }, async (response) =>
    toLabelSummary(await readJson(response)),
  );
}

export function deleteLabel(id: number, signal?: AbortSignal): Promise<ApiResult<void>> {
  return authed({ method: 'DELETE', path: '/api/labels/' + id, signal }, readNothing);
}

const EXPORT_FILE_NAME = 'mes-donnees.json';

// Lien temporaire vers un blob: (pas de jeton dans l'URL) ; l'URL est révoquée ensuite.
function offerDownload(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = EXPORT_FILE_NAME;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // Laisse le navigateur démarrer l'enregistrement avant de libérer le blob.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Télécharge l'export du compte. Le corps est lu en entier avant tout : si la
 * lecture échoue, aucun fichier n'est proposé.
 */
export async function exportAccount(signal?: AbortSignal): Promise<ApiResult<void>> {
  const result = await authed(
    { method: 'GET', path: '/api/account/export', signal },
    (response) => response.blob(),
  );
  if (result.kind !== 'ok') {
    return result;
  }
  // Écran quitté ou déconnexion pendant la lecture : rien n'est proposé.
  if (signal?.aborted === true) {
    return { kind: 'aborted' };
  }
  offerDownload(result.data);
  return { kind: 'ok', data: undefined };
}

/** En cas de succès, la session est effacée avec le message « compte supprimé ». */
export async function deleteAccount(
  password: string,
  signal?: AbortSignal,
): Promise<ApiResult<void>> {
  const token = getSession()?.token;
  const result = await authed(
    { method: 'POST', path: '/api/account/delete', body: { password }, signal },
    readNothing,
  );
  if (result.kind === 'ok' && token !== undefined && getSession()?.token === token) {
    clearSession('deleted');
  }
  return result;
}
