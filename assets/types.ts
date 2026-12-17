// Types du contrat de l'API (voir README, section Routes).

export const TASK_STATUSES = ['a_faire', 'en_cours', 'terminee'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['basse', 'normale', 'haute'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export interface Task {
  id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  /** Date AAAA-MM-JJ ou null. */
  dueDate: string | null;
}

/** Corps de création ou de modification : seul le titre est obligatoire. */
export interface TaskInput {
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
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
