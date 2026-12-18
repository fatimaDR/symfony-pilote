// Types du contrat de l'API (voir README, section Routes).

export const TASK_STATUSES = ['a_faire', 'en_cours', 'terminee'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['basse', 'normale', 'haute'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** Plafonds de l'API (ADR 006) : le serveur reste juge, ces valeurs servent aux textes et aux limites d'interface. */
export const LABEL_MAX_PER_OWNER = 50;
export const LABEL_MAX_PER_TASK = 10;
export const LABEL_MAX_IN_FILTER = 5;

/** Étiquette attachée à une tâche. */
export interface Label {
  id: number;
  name: string;
}

/** Étiquette de l'écran « Étiquettes » : avec le nombre de tâches qui la portent. */
export interface LabelSummary extends Label {
  taskCount: number;
}

export interface Task {
  id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  /** Date AAAA-MM-JJ ou null. */
  dueDate: string | null;
  /** Triées par nom ; liste vide pour une tâche sans étiquette. */
  labels: Label[];
}

/** Corps de création ou de modification : seul le titre est obligatoire. */
export interface TaskInput {
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
  /** Remplace l'ensemble des étiquettes ; absent, les liens ne sont pas touchés. */
  labelIds?: number[];
}

export interface TaskPage {
  items: Task[];
  page: number;
  perPage: number;
  total: number;
}

/** Erreur de champ renvoyée avec un 422. */
export interface Violation {
  propertyPath: string;
  title: string;
}

/** Retourne le statut si la valeur en est un, sinon null. */
export function toStatus(value: unknown): TaskStatus | null {
  return TASK_STATUSES.find((status) => status === value) ?? null;
}
