import { taskPath } from '../router';
import type { Task } from '../types';
import { formatDueDate, PRIORITY_LABELS, STATUS_LABELS } from './labels';
import { Link } from './Link';

export function TaskRow({ task, onDelete }: { task: Task; onDelete: (task: Task) => void }) {
  return (
    <li className="task">
      <h3 className="task-title">{task.title}</h3>
      <dl className="task-meta">
        <div>
          <dt>Statut</dt>
          <dd>
            <span className={`status-badge status-${task.status}`}>{STATUS_LABELS[task.status]}</span>
          </dd>
        </div>
        <div>
          <dt>Priorité</dt>
          <dd className={`priority-${task.priority}`}>{PRIORITY_LABELS[task.priority]}</dd>
        </div>
        <div>
          <dt>Échéance</dt>
          <dd>{task.dueDate === null ? 'Aucune' : formatDueDate(task.dueDate)}</dd>
        </div>
        {task.labels.length > 0 && (
          <div>
            <dt>Étiquettes</dt>
            <dd>
              <ul className="label-tags">
                {task.labels.map((label) => (
                  <li key={label.id} className="label-tag">
                    {label.name}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>
      <div className="actions">
        <Link to={taskPath(task.id)} className="button button-secondary" aria-label={`Modifier la tâche ${task.title}`}>
          Modifier
        </Link>
        <button
          type="button"
          className="button button-secondary button-quiet-danger"
          aria-label={`Supprimer la tâche ${task.title}`}
          onClick={() => onDelete(task)}
        >
          Supprimer
        </button>
      </div>
    </li>
  );
}
