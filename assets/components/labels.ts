// Libellés français et formats d'affichage.

import { TASK_PRIORITIES, type TaskPriority, type TaskStatus } from '../types';

export const STATUS_LABELS: Record<TaskStatus, string> = {
  a_faire: 'À faire',
  en_cours: 'En cours',
  terminee: 'Terminée',
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  basse: 'Basse',
  normale: 'Normale',
  haute: 'Haute',
};

export function toPriority(value: unknown): TaskPriority | null {
  return TASK_PRIORITIES.find((priority) => priority === value) ?? null;
}

export function plural(count: number, one: string, many: string): string {
  return count > 1 ? many : one;
}

/**
 * Date AAAA-MM-JJ affichée en français. Ce n'est pas un instant : on la lit en
 * UTC et on la formate en UTC, pour qu'aucun fuseau horaire ne décale le jour.
 */
export function formatDueDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) {
    return value;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return value;
  }
  return date.toLocaleDateString('fr-FR', { dateStyle: 'long', timeZone: 'UTC' });
}

/** Délai lisible : en secondes sous une minute, sinon en minutes (arrondi au-dessus). */
export function formatDelay(seconds: number): string {
  if (seconds < 60) {
    const count = Math.max(1, seconds);
    return `${count} ${plural(count, 'seconde', 'secondes')}`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} ${plural(minutes, 'minute', 'minutes')}`;
}
