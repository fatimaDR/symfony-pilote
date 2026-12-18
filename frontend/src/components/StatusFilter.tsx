import { TASK_STATUSES, type TaskStatus } from '../types';
import { STATUS_LABELS } from './labels';

interface StatusFilterProps {
  status: TaskStatus | null;
  onChange: (status: TaskStatus | null) => void;
}

export function StatusFilter({ status, onChange }: StatusFilterProps) {
  const options: { value: TaskStatus | null; label: string }[] = [
    { value: null, label: 'Toutes' },
    ...TASK_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] })),
  ];
  return (
    <div role="group" aria-label="Filtrer par statut" className="filter">
      {options.map((option) => (
        <button
          key={option.value ?? 'all'}
          type="button"
          className="button button-secondary"
          aria-pressed={option.value === status}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
