// Outils communs : API simulée par page.route, diagnostics (console, CSP) et connexion rapide.
// Aucune requête /api/ ne doit atteindre un serveur : tout passe par FakeApi.handle().
// La page est servie par l'aperçu (4173) et appelle l'API sur une autre origine (8001) : la simulation ajoute donc aux
// réponses les en-têtes CORS du backend (ADR 007). Une requête /api/ envoyée à l'origine de la page est un défaut (CA190).

import { expect, test as base, type BrowserContext, type Page, type Route } from '@playwright/test';

import { API_ORIGIN, FRONTEND_ORIGIN } from '../../playwright.commun.config.ts';

/** Origine de la page et origine de l'API (ADR 007) : définies une seule fois, dans la configuration. */
export { API_ORIGIN, FRONTEND_ORIGIN };

/** En-têtes CORS du backend (nelmio_cors.yaml) pour l'origine du frontend de test. */
export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': FRONTEND_ORIGIN,
  'Access-Control-Expose-Headers': 'Retry-After',
  Vary: 'Origin',
};

export const PASSWORD = 'mot-de-passe-long-1';
export const ALICE = 'alice@example.com';
export const BOB = 'bob@example.com';
const SESSION_KEY = 'pilote.session';

export type Status = 'a_faire' | 'en_cours' | 'terminee';
export type Priority = 'basse' | 'normale' | 'haute';

export interface FakeTask {
  id: number;
  owner: string;
  title: string;
  description: string | null;
  status: Status;
  priority: Priority;
  dueDate: string | null;
  /** Identifiants des étiquettes attachées (ADR 006). */
  labelIds: number[];
}

export interface FakeLabel {
  id: number;
  owner: string;
  name: string;
}

export interface ApiCall {
  method: string;
  path: string;
  query: URLSearchParams;
  token: string | null;
  body: unknown;
}

export interface Violation {
  propertyPath: string;
  title: string;
}

export type Reply =
  | { status: number; body?: unknown; headers?: Record<string, string>; contentType?: string }
  | 'abort';

type RuleReply = (call: ApiCall) => Reply | undefined | Promise<Reply | undefined>;

interface Rule {
  method: string;
  path: RegExp;
  reply: RuleReply;
  times: number;
}

export function problem(status: number, detail: string, violations?: Violation[], headers?: Record<string, string>): Reply {
  return {
    status,
    contentType: 'application/problem+json',
    headers,
    body: { type: 'about:blank', title: 'Erreur', status, detail, ...(violations === undefined ? {} : { violations }) },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function field(body: unknown, key: string): unknown {
  return isRecord(body) ? body[key] : undefined;
}

function isRealDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Clé de doublon (ADR 006) : pliage de casse puis retrait des accents. */
export function labelKey(name: string): string {
  return name.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '').normalize('NFC');
}

/** Nom affiché : NFC, espaces réduites à une, extrémités retirées. */
function displayName(name: string): string {
  return name.normalize('NFC').replace(/\p{Zs}+/gu, ' ').trim();
}

function graphemes(text: string): number {
  return [...new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(text)].length;
}

export const UNKNOWN_LABEL = 'Étiquette inconnue.';
export const LABEL_EXISTS = 'Cette étiquette existe déjà.';
export const LABEL_MAX = 'Vous avez atteint le maximum de 50 étiquettes.';

/** Simulation du contrat de l'API (README) : mêmes statuts, mêmes textes de validation. */
export class FakeApi {
  readonly calls: ApiCall[] = [];
  /** Requêtes /api/ que ni une règle ni le comportement par défaut ne prévoyaient. */
  readonly unexpected: string[] = [];
  /** Préflights OPTIONS que page.route a vus (essai 14 : Chrome les traite sans les passer à page.route). */
  readonly preflights: string[] = [];
  readonly users = new Map<string, string>();
  readonly tokens = new Map<string, string>();
  /** Corps JSON envoyés par GET /api/account/export, dans l'ordre. */
  readonly exports: string[] = [];
  tasks: FakeTask[] = [];
  labels: FakeLabel[] = [];
  private nextTaskId = 1;
  private nextLabelId = 1;
  private nextToken = 1;
  private rules: Rule[] = [];
  private pending = 0;

  async install(context: BrowserContext): Promise<void> {
    // Toutes les origines : une requête /api/ vers la page elle-même doit être vue et refusée, pas servie par l'aperçu.
    await context.route(/\/api\//, (route) => this.handle(route));
  }

  // --- Préparation ---

  addUser(email: string, password: string = PASSWORD): void {
    this.users.set(email, password);
  }

  issueToken(email: string): string {
    const token = `${this.nextToken++}`.padStart(8, '0').repeat(8);
    this.tokens.set(token, email);
    return token;
  }

  revokeAllTokens(): void {
    this.tokens.clear();
  }

  addTask(owner: string, overrides: Partial<Omit<FakeTask, 'id' | 'owner'>> = {}): FakeTask {
    const task: FakeTask = {
      id: this.nextTaskId++,
      owner,
      title: `Tâche ${this.nextTaskId - 1}`,
      description: null,
      status: 'a_faire',
      priority: 'normale',
      dueDate: null,
      labelIds: [],
      ...overrides,
    };
    this.tasks.push(task);
    return task;
  }

  addLabel(owner: string, name: string): FakeLabel {
    const label: FakeLabel = { id: this.nextLabelId++, owner, name };
    this.labels.push(label);
    return label;
  }

  /** Attache des étiquettes (par objet) à une tâche. */
  attach(task: FakeTask, ...labels: FakeLabel[]): void {
    task.labelIds = labels.map((label) => label.id);
  }

  removeLabel(id: number): void {
    this.labels = this.labels.filter((label) => label.id !== id);
    for (const task of this.tasks) {
      task.labelIds = task.labelIds.filter((value) => value !== id);
    }
  }

  private labelsOf(owner: string): FakeLabel[] {
    return this.labels.filter((label) => label.owner === owner).sort((a, b) => labelKey(a.name).localeCompare(labelKey(b.name)));
  }

  private toView(task: FakeTask): Record<string, unknown> {
    const { owner: _owner, labelIds, ...view } = task;
    const labels = this.labels
      .filter((label) => labelIds.includes(label.id))
      .sort((a, b) => labelKey(a.name).localeCompare(labelKey(b.name)))
      .map((label) => ({ id: label.id, name: label.name }));
    return { ...view, labels };
  }

  private summary(label: FakeLabel): { id: number; name: string; taskCount: number } {
    return { id: label.id, name: label.name, taskCount: this.tasks.filter((task) => task.labelIds.includes(label.id)).length };
  }

  addTasks(owner: string, count: number, overrides: (index: number) => Partial<Omit<FakeTask, 'id' | 'owner'>> = () => ({})): FakeTask[] {
    return Array.from({ length: count }, (_, index) => this.addTask(owner, overrides(index)));
  }

  removeTask(id: number): void {
    this.tasks = this.tasks.filter((task) => task.id !== id);
  }

  /** Règle prioritaire sur le comportement par défaut ; `reply` rend undefined pour laisser passer. */
  rule(method: string, path: RegExp, reply: RuleReply, times: number = Number.POSITIVE_INFINITY): void {
    this.rules.push({ method, path, reply, times });
  }

  respondOnce(method: string, path: RegExp, reply: Reply, times = 1): void {
    this.rule(method, path, () => reply, times);
  }

  /** Retient les requêtes correspondantes jusqu'à release(), puis les traite normalement. */
  hold(method: string, path: RegExp): { release: () => void } {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.rule(method, path, async () => {
      await gate;
      return undefined;
    });
    return { release };
  }

  callsTo(method: string, path: RegExp): ApiCall[] {
    return this.calls.filter((call) => call.method === method && path.test(call.path));
  }

  // --- Traitement ---

  /**
   * Attend que les requêtes déclenchées par l'ouverture d'un écran soient parties et traitées (au plus 1,5 s).
   * Les formulaires de tâche lisent la liste des étiquettes à l'ouverture : sans cette attente, un jeton révoqué
   * aussitôt après l'ouverture ferait échouer cette lecture, et non l'action que le test veut observer.
   */
  async settled(): Promise<void> {
    const deadline = Date.now() + 1_500;
    let seen = -1;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      if (this.pending === 0 && this.calls.length === seen) {
        return;
      }
      seen = this.calls.length;
    }
  }

  private async handle(route: Route): Promise<void> {
    this.pending += 1;
    try {
      await this.process(route);
    } finally {
      this.pending -= 1;
    }
  }

  private async process(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== API_ORIGIN) {
      // Un appel d'API envoyé ailleurs que sur l'origine de l'API (CA190) : refusé et signalé.
      this.unexpected.push(`${request.method()} ${url.origin}${url.pathname}`);
      await route.fulfill({ status: 599, body: 'appel d\'API hors de l\'origine de l\'API' }).catch(() => undefined);
      return;
    }
    if (request.method() === 'OPTIONS') {
      // Comme le backend (Nelmio) : succès sans corps, sans jeton, sans compter dans les calls.
      this.preflights.push(url.pathname);
      await route
        .fulfill({
          status: 204,
          headers: {
            ...CORS_HEADERS,
            'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE',
            'Access-Control-Allow-Headers': 'authorization, content-type',
            'Access-Control-Max-Age': '600',
          },
        })
        .catch(() => undefined);
      return;
    }
    const header = request.headers().authorization;
    const text = request.postData();
    let body: unknown;
    if (text !== null) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    const call: ApiCall = {
      method: request.method(),
      path: url.pathname,
      query: url.searchParams,
      token: header?.startsWith('Bearer ') === true ? header.slice(7) : null,
      body,
    };
    this.calls.push(call);

    let reply: Reply | undefined;
    for (const rule of this.rules) {
      if (rule.times > 0 && rule.method === call.method && rule.path.test(call.path)) {
        reply = await rule.reply(call);
        if (reply !== undefined) {
          rule.times -= 1;
          break;
        }
      }
    }
    reply ??= this.respond(call);
    if (reply === 'abort') {
      await route.abort('failed').catch(() => undefined);
      return;
    }
    await route
      .fulfill({
        status: reply.status,
        headers: { ...CORS_HEADERS, ...reply.headers },
        contentType: reply.body === undefined ? undefined : (reply.contentType ?? 'application/json'),
        body: reply.body === undefined ? undefined : typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body),
      })
      .catch(() => undefined); // page fermée pendant une requête retenue
  }

  private emailOf(call: ApiCall): string | null {
    return call.token === null ? null : (this.tokens.get(call.token) ?? null);
  }

  private respond(call: ApiCall): Reply {
    const { method, path } = call;
    if (method === 'POST' && path === '/api/register') {
      return this.register(call.body);
    }
    if (method === 'POST' && path === '/api/login') {
      return this.login(call.body);
    }
    const owner = this.emailOf(call);
    if (method === 'POST' && path === '/api/logout') {
      if (owner === null || call.token === null) {
        return problem(401, 'Une authentification valide est requise.');
      }
      this.tokens.delete(call.token);
      return { status: 204 };
    }
    if (path.startsWith('/api/tasks') || path.startsWith('/api/labels') || path === '/api/account/delete' || path === '/api/account/export') {
      if (owner === null) {
        return problem(401, 'Une authentification valide est requise.');
      }
      if (method === 'GET' && path === '/api/account/export') {
        return this.exportAccount(owner);
      }
      if (method === 'POST' && path === '/api/account/delete') {
        return this.deleteAccount(owner, call.body);
      }
      if (path === '/api/labels') {
        if (method === 'GET') {
          return { status: 200, body: { items: this.labelsOf(owner).map((label) => this.summary(label)) } };
        }
        if (method === 'POST') {
          return this.createLabel(owner, call.body);
        }
      }
      const labelMatch = /^\/api\/labels\/(\d+)$/.exec(path);
      if (labelMatch?.[1] !== undefined) {
        const label = this.labels.find((candidate) => candidate.id === Number(labelMatch[1]) && candidate.owner === owner);
        if (label === undefined) {
          return problem(404, 'La ressource demandée est introuvable.');
        }
        if (method === 'GET') {
          return { status: 200, body: this.summary(label) };
        }
        if (method === 'PATCH') {
          return this.renameLabel(owner, label, call.body);
        }
        if (method === 'DELETE') {
          this.removeLabel(label.id);
          return { status: 204 };
        }
      }
      if (method === 'GET' && path === '/api/tasks') {
        return this.list(owner, call.query);
      }
      if (method === 'POST' && path === '/api/tasks') {
        return this.create(owner, call.body);
      }
      const match = /^\/api\/tasks\/(\d+)$/.exec(path);
      if (match?.[1] !== undefined) {
        const task = this.tasks.find((candidate) => candidate.id === Number(match[1]) && candidate.owner === owner);
        if (task === undefined) {
          return problem(404, 'La ressource demandée est introuvable.');
        }
        if (method === 'GET') {
          return { status: 200, body: this.toView(task) };
        }
        if (method === 'PATCH') {
          return this.update(task, call.body);
        }
        if (method === 'DELETE') {
          this.removeTask(task.id);
          return { status: 204 };
        }
      }
    }
    this.unexpected.push(`${method} ${path}`);
    return { status: 599, body: { error: 'requête non prévue par la simulation' } };
  }

  private register(body: unknown): Reply {
    const email = field(body, 'email');
    const password = field(body, 'password');
    const violations: Violation[] = [];
    if (typeof email !== 'string' || email.trim() === '') {
      violations.push({ propertyPath: 'email', title: "L'e-mail est obligatoire." });
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      violations.push({ propertyPath: 'email', title: "L'e-mail n'est pas valide." });
    }
    if (typeof password !== 'string') {
      violations.push({ propertyPath: 'password', title: 'Le mot de passe est obligatoire.' });
    } else if ([...password].length < 12) {
      violations.push({ propertyPath: 'password', title: 'Le mot de passe doit contenir au moins 12 caractères.' });
    }
    if (violations.length > 0) {
      return problem(422, 'Les données envoyées sont invalides.', violations);
    }
    const normalized = String(email).toLowerCase();
    if (this.users.has(normalized)) {
      return problem(422, 'Les données envoyées sont invalides.', [{ propertyPath: 'email', title: 'Cet e-mail est déjà utilisé.' }]);
    }
    this.users.set(normalized, String(password));
    return { status: 201, body: { id: this.users.size, email: normalized } };
  }

  private login(body: unknown): Reply {
    const email = field(body, 'email');
    const password = field(body, 'password');
    if (typeof email !== 'string' || typeof password !== 'string' || this.users.get(email.toLowerCase()) !== password) {
      return problem(401, 'Une authentification valide est requise.');
    }
    return { status: 200, body: { token: this.issueToken(email.toLowerCase()), tokenType: 'Bearer', expiresIn: 3600 } };
  }

  private deleteAccount(owner: string, body: unknown): Reply {
    const password = field(body, 'password');
    if (typeof password !== 'string' || this.users.get(owner) !== password) {
      return problem(403, 'Mot de passe incorrect.');
    }
    this.users.delete(owner);
    this.tasks = this.tasks.filter((task) => task.owner !== owner);
    this.labels = this.labels.filter((label) => label.owner !== owner);
    for (const [token, email] of this.tokens) {
      if (email === owner) {
        this.tokens.delete(token);
      }
    }
    return { status: 204 };
  }

  /** Contrat de l'ADR 005 : e-mail et toutes les tâches (id décroissant), JSON lisible, pièce jointe, jamais en cache. */
  private exportAccount(owner: string): Reply {
    const tasks = this.tasks
      .filter((task) => task.owner === owner)
      .sort((a, b) => b.id - a.id)
      .map((task) => this.toView(task));
    const labels = this.labelsOf(owner).map((label) => ({ id: label.id, name: label.name }));
    const text = JSON.stringify({ exportedAt: new Date().toISOString(), account: { email: owner }, labels, tasks }, null, 4);
    this.exports.push(text);
    return {
      status: 200,
      contentType: 'application/json; charset=UTF-8',
      headers: {
        'Content-Disposition': 'attachment; filename="mes-donnees.json"',
        'Cache-Control': 'no-store, private',
        'X-Content-Type-Options': 'nosniff',
      },
      body: text,
    };
  }

  private list(owner: string, query: URLSearchParams): Reply {
    const status = query.get('status');
    const page = query.get('page');
    const violations: Violation[] = [];
    if (page !== null && !/^[1-9][0-9]{0,8}$/.test(page)) {
      violations.push({ propertyPath: 'page', title: 'La page doit être un entier supérieur ou égal à 1.' });
    }
    if (status !== null && !['a_faire', 'en_cours', 'terminee'].includes(status)) {
      violations.push({ propertyPath: 'status', title: 'Le statut doit être a_faire, en_cours ou terminee.' });
    }
    const wanted = query.getAll('label');
    const distinct = [...new Set(wanted.map((value) => (/^[1-9][0-9]{0,9}$/.test(value) ? value : "?" + value)))];
    const known = new Set(this.labelsOf(owner).map((label) => String(label.id)));
    if (distinct.length > 5 || distinct.some((value) => !known.has(value))) {
      violations.push({ propertyPath: 'label', title: UNKNOWN_LABEL });
    }
    if (violations.length > 0) {
      return problem(422, 'Les données envoyées sont invalides.', violations);
    }
    const perPage = 20;
    const number = page === null ? 1 : Number(page);
    const matching = this.tasks
      .filter(
        (task) =>
          task.owner === owner &&
          (status === null || task.status === status) &&
          distinct.every((id) => task.labelIds.includes(Number(id))),
      )
      .sort((a, b) => b.id - a.id);
    const items = matching.slice((number - 1) * perPage, number * perPage).map((task) => this.toView(task));
    return { status: 200, body: { items, page: number, perPage, total: matching.length } };
  }

  /** Contrôle de `labelIds` : forme, 10 au plus, propriété (même message pour inconnue, supprimée ou d'autrui). */
  private checkLabelIds(owner: string, body: unknown): { violations: Violation[]; ids: number[] | undefined } {
    if (!isRecord(body) || !('labelIds' in body)) {
      return { violations: [], ids: undefined };
    }
    const value = body.labelIds;
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'number' || !Number.isInteger(item) || item < 1)) {
      return { violations: [{ propertyPath: 'labelIds', title: 'La liste des étiquettes doit contenir des identifiants entiers positifs.' }], ids: undefined };
    }
    const ids = [...new Set(value as number[])];
    if (ids.length > 10) {
      return { violations: [{ propertyPath: 'labelIds', title: 'Une tâche porte 10 étiquettes au plus.' }], ids: undefined };
    }
    const mine = new Set(this.labelsOf(owner).map((label) => label.id));
    if (ids.some((id) => !mine.has(id))) {
      return { violations: [{ propertyPath: 'labelIds', title: UNKNOWN_LABEL }], ids: undefined };
    }
    return { violations: [], ids };
  }

  private checkName(body: unknown): { violations: Violation[]; name: string } {
    const raw = field(body, 'name');
    if (typeof raw !== 'string') {
      return { violations: [{ propertyPath: 'name', title: 'Le nom doit être un texte.' }], name: '' };
    }
    const name = displayName(raw);
    if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) {
      return { violations: [{ propertyPath: 'name', title: "Le nom ne doit pas contenir de caractère de contrôle." }], name };
    }
    if (name === '') {
      return { violations: [{ propertyPath: 'name', title: 'Le nom ne doit pas être vide.' }], name };
    }
    if (graphemes(name) > 30) {
      return { violations: [{ propertyPath: 'name', title: 'Le nom ne doit pas dépasser 30 caractères.' }], name };
    }
    return { violations: [], name };
  }

  private createLabel(owner: string, body: unknown): Reply {
    const { violations, name } = this.checkName(body);
    if (violations.length > 0) {
      return problem(422, 'Les données envoyées sont invalides.', violations);
    }
    // « maximum atteint » passe avant « existe déjà » (ADR 006).
    if (this.labelsOf(owner).length >= 50) {
      return problem(409, 'Conflit.', [{ propertyPath: 'name', title: LABEL_MAX }]);
    }
    if (this.labelsOf(owner).some((label) => labelKey(label.name) === labelKey(name))) {
      return problem(409, 'Conflit.', [{ propertyPath: 'name', title: LABEL_EXISTS }]);
    }
    const label = this.addLabel(owner, name);
    return { status: 201, headers: { Location: `/api/labels/${label.id}` }, body: this.summary(label) };
  }

  private renameLabel(owner: string, label: FakeLabel, body: unknown): Reply {
    const { violations, name } = this.checkName(body);
    if (violations.length > 0) {
      return problem(422, 'Les données envoyées sont invalides.', violations);
    }
    if (this.labelsOf(owner).some((other) => other.id !== label.id && labelKey(other.name) === labelKey(name))) {
      return problem(409, 'Conflit.', [{ propertyPath: 'name', title: LABEL_EXISTS }]);
    }
    label.name = name;
    return { status: 200, body: this.summary(label) };
  }

  private validateTask(body: unknown): Violation[] {
    const violations: Violation[] = [];
    const title = field(body, 'title');
    const description = field(body, 'description');
    const dueDate = field(body, 'dueDate');
    if (typeof title !== 'string' || title.trim() === '') {
      violations.push({ propertyPath: 'title', title: 'Le titre ne doit pas être vide.' });
    } else if ([...title].length > 120) {
      violations.push({ propertyPath: 'title', title: 'Le titre ne doit pas dépasser 120 caractères.' });
    }
    if (typeof description === 'string' && [...description].length > 2000) {
      violations.push({ propertyPath: 'description', title: 'La description ne doit pas dépasser 2000 caractères.' });
    }
    if (dueDate !== null && dueDate !== undefined && (typeof dueDate !== 'string' || !isRealDate(dueDate))) {
      violations.push({ propertyPath: 'dueDate', title: "L'échéance doit être une date réelle au format AAAA-MM-JJ." });
    }
    return violations;
  }

  private create(owner: string, body: unknown): Reply {
    const checked = this.checkLabelIds(owner, body);
    const violations = [...this.validateTask(body), ...checked.violations];
    if (violations.length > 0) {
      return problem(422, 'Les données envoyées sont invalides.', violations);
    }
    const status = field(body, 'status');
    const priority = field(body, 'priority');
    const description = field(body, 'description');
    const dueDate = field(body, 'dueDate');
    const task = this.addTask(owner, {
      title: String(field(body, 'title')),
      description: typeof description === 'string' ? description : null,
      status: status === 'en_cours' || status === 'terminee' ? status : 'a_faire',
      priority: priority === 'basse' || priority === 'haute' ? priority : 'normale',
      dueDate: typeof dueDate === 'string' ? dueDate : null,
      labelIds: checked.ids ?? [],
    });
    return { status: 201, headers: { Location: `/api/tasks/${task.id}` }, body: this.toView(task) };
  }

  private update(task: FakeTask, body: unknown): Reply {
    const checked = this.checkLabelIds(task.owner, body);
    const violations = [...this.validateTask(body), ...checked.violations];
    if (violations.length > 0) {
      return problem(422, 'Les données envoyées sont invalides.', violations);
    }
    const status = field(body, 'status');
    const priority = field(body, 'priority');
    const description = field(body, 'description');
    const dueDate = field(body, 'dueDate');
    task.title = String(field(body, 'title'));
    task.description = typeof description === 'string' ? description : null;
    if (status === 'a_faire' || status === 'en_cours' || status === 'terminee') {
      task.status = status;
    }
    if (priority === 'basse' || priority === 'normale' || priority === 'haute') {
      task.priority = priority;
    }
    task.dueDate = typeof dueDate === 'string' ? dueDate : null;
    if (checked.ids !== undefined) {
      task.labelIds = checked.ids;
    }
    return { status: 200, body: this.toView(task) };
  }
}

// --- Diagnostics : erreurs de console, erreurs de page, violations CSP ---

export interface Diagnostics {
  /** Messages de console de type error (hors échecs de chargement des statuts HTTP simulés). */
  errors: string[];
  /** Tout ce qui a été écrit dans la console, pour vérifier qu'aucun secret n'y passe. */
  everything: string[];
  /** À appeler par un test qui provoque une erreur volontairement. */
  forget(): void;
}

const SIMULATED_FAILURE = /^Failed to load resource/;

export const withDiagnostics = base.extend<{ diagnostics: Diagnostics }>({
  diagnostics: [
    async ({ context }, use) => {
      const diagnostics: Diagnostics = {
        errors: [],
        everything: [],
        forget() {
          diagnostics.errors.length = 0;
        },
      };
      await context.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          console.error(`Violation CSP : ${event.violatedDirective} ${event.blockedURI}`);
        });
      });
      context.on('console', (message) => {
        diagnostics.everything.push(message.text());
        if (message.type() !== 'error') {
          return;
        }
        // Les réponses HTTP simulées (401, 404, 500, requête coupée) laissent cette ligne dans la console.
        if (SIMULATED_FAILURE.test(message.text()) && message.location().url.includes('/api/')) {
          return;
        }
        diagnostics.errors.push(`${message.text()} (${message.location().url})`);
      });
      context.on('weberror', (error) => {
        diagnostics.errors.push(`Erreur de page : ${error.error().message}`);
      });
      await use(diagnostics);
      expect(diagnostics.errors, 'erreurs de console, de page ou violations CSP').toEqual([]);
    },
    { auto: true },
  ],
});

/** Test avec API simulée : une requête non prévue ou un échec de console fait échouer le test. */
export const test = withDiagnostics.extend<{ api: FakeApi }>({
  api: [
    async ({ context }, use) => {
      const api = new FakeApi();
      await api.install(context);
      await use(api);
      expect(api.unexpected, "requêtes /api/ non prévues par la simulation (elles n'atteignent jamais le serveur)").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

// --- Gestes courants ---

/** Ouvre la page avec une session déjà enregistrée (jeton valable pour la simulation). */
export async function signInAs(page: Page, api: FakeApi, email: string, target: string): Promise<string> {
  api.addUser(email);
  const token = api.issueToken(email);
  await page.goto('/connexion');
  await page.evaluate(
    ([key, value]) => sessionStorage.setItem(key, value),
    [SESSION_KEY, JSON.stringify({ token, expiresAt: Date.now() + 3_600_000 })] as const,
  );
  await page.goto(target);
  await api.settled();
  return token;
}

export async function storedSession(page: Page): Promise<string | null> {
  return page.evaluate((key) => sessionStorage.getItem(key), SESSION_KEY);
}

export async function fillCredentials(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
}

/** Connexion par l'écran (la simulation connaît l'utilisateur). */
export async function loginThroughForm(page: Page, api: FakeApi, email: string): Promise<void> {
  api.addUser(email);
  await page.goto('/connexion');
  await fillCredentials(page, email, PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mes tâches' })).toBeVisible();
}

/** Dates et libellés de la liste : titres des lignes affichées, dans l'ordre. */
export async function listedTitles(page: Page): Promise<string[]> {
  return page.locator('li.task .task-title').allTextContents();
}

/**
 * Affiche l'écran « Page introuvable » : le frontend sert la page pour toute adresse (statut 200, CA208) ; ici on change
 * l'adresse sans recharger la page, pour garder la session et l'état en cours.
 */
export async function showNotFoundScreen(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.history.pushState({}, '', '/page-inexistante');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
}
