import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createTask, updateTask } from '../api';
import { navigate, PATHS } from '../router';
import { getLastListPath } from '../session';
import {
  LABEL_MAX_PER_TASK,
  TASK_PRIORITIES,
  TASK_STATUSES,
  toStatus,
  type LabelSummary,
  type Task,
  type TaskInput,
} from '../types';
import { Alert } from './Alert';
import { Field } from './Field';
import { errorsFromFailure, NO_ERRORS, type FormErrors } from './formErrors';
import { LabelPicker } from './LabelPicker';
import { PRIORITY_LABELS, STATUS_LABELS, toPriority } from './labels';
import type { LoadState } from './useLoad';
import { useFocusFirstError, useSubmit } from './useSubmit';

const FIELDS = ['title', 'description', 'status', 'priority', 'dueDate', 'labelIds'] as const;
// Texte de TaskInput.php, pour une date incomplète que le navigateur rend comme une valeur vide.
// Texte de TaskInput.php pour un titre vide.
const EMPTY_TITLE = 'Le titre ne doit pas être vide.';
// Texte de TaskInput.php pour plus de 10 étiquettes : la demande n'est pas envoyée.
const TOO_MANY_LABELS = 'Une tâche porte 10 étiquettes au plus.';
// Étiquette supprimée ailleurs alors qu'elle était attachée ou cochée.
const LABEL_GONE = "Une étiquette n'existe plus : elle a été retirée de la tâche.";
const BAD_DATE = "L'échéance doit être une date réelle au format AAAA-MM-JJ.";

interface TaskEditorProps {
  /** null pour une création. */
  task: Task | null;
  /** Appelé si l'API répond 404 à l'enregistrement. */
  onMissing: () => void;
  /** Étiquettes du compte : tant qu'elles ne sont pas chargées, `labelIds` n'est jamais envoyé. */
  labels: LoadState<LabelSummary[]>;
  onRetryLabels: () => void;
}

/** Mêmes champs en création et en modification. */
export function TaskEditor({ task, onMissing, labels, onRetryLabels }: TaskEditorProps) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [status, setStatus] = useState(task?.status ?? 'a_faire');
  const [priority, setPriority] = useState(task?.priority ?? 'normale');
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '');
  const [labelIds, setLabelIds] = useState<number[]>(task?.labels.map((label) => label.id) ?? []);
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [attempt, setAttempt] = useState(0);
  const [labelGone, setLabelGone] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const { busy, submit } = useSubmit();
  useFocusFirstError(form, attempt);

  // Liste chargée (ouverture, « Réessayer » ou relecture après un 422) : une étiquette cochée mais absente de la liste
  // n'existe plus. Elle est invisible dans le sélecteur et ferait refuser chaque envoi : on la retire et on le dit.
  useEffect(() => {
    if (labels.kind !== 'ready') {
      return;
    }
    const existing = new Set(labels.data.map((label) => label.id));
    const kept = labelIds.filter((id) => existing.has(id));
    if (kept.length !== labelIds.length) {
      setLabelIds(kept);
      setLabelGone(true);
      setErrors((current) => {
        const { labelIds: _gone, ...fields } = current.fields;
        return { ...current, fields };
      });
    }
    // Seul un nouveau résultat de chargement déclenche le contrôle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labels]);

  function refuse(next: FormErrors) {
    setErrors(next);
    setAttempt((value) => value + 1);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors(NO_ERRORS);
    void submit(async (signal) => {
      const missing: Record<string, string> = {};
      if (title.trim() === '') {
        missing.title = EMPTY_TITLE;
      }
      if (dateInput.current?.validity.badInput === true) {
        missing.dueDate = BAD_DATE;
      }
      const sendLabels = labels.kind === 'ready';
      // Le plafond ne compte que les étiquettes visibles dans la liste chargée.
      const visible = labels.kind === 'ready' ? labelIds.filter((id) => labels.data.some((label) => label.id === id)) : labelIds;
      if (sendLabels && visible.length > LABEL_MAX_PER_TASK) {
        missing.labelIds = TOO_MANY_LABELS;
      }
      if (Object.keys(missing).length > 0) {
        refuse({ fields: missing, general: null });
        return;
      }
      const input: TaskInput = {
        title,
        description: description.trim() === '' ? null : description,
        status,
        priority,
        dueDate: dueDate === '' ? null : dueDate,
        // Liste non chargée : le champ est omis, les étiquettes de la tâche restent telles quelles.
        ...(sendLabels ? { labelIds } : {}),
      };
      const result = task === null ? await createTask(input, signal) : await updateTask(task.id, input, signal);
      if (result.kind === 'ok') {
        // Création : liste de départ. Modification : liste telle qu'on l'a quittée (filtre et page).
        navigate(task === null ? PATHS.tasks : (getLastListPath() ?? PATHS.tasks), { replace: true });
      } else if (result.kind === 'not-found') {
        onMissing();
      } else if (result.kind !== 'aborted') {
        refuse(errorsFromFailure(result, FIELDS));
        // 422 sur les étiquettes : la liste est relue, la règle ci-dessus retire celles qui n'existent plus.
        if (result.kind === 'invalid' && result.violations.some((violation) => violation.propertyPath === 'labelIds')) {
          onRetryLabels();
        }
      }
    });
  }

  return (
    <form ref={form} noValidate onSubmit={handleSubmit}>
      {errors.general !== null && <Alert tone="error">{errors.general}</Alert>}
      <Field id="title" label="Titre" error={errors.fields.title}>
        {(control) => (
          <input {...control} type="text" name="title" value={title} onChange={(event) => setTitle(event.target.value)} />
        )}
      </Field>
      <Field id="description" label="Description (facultative)" error={errors.fields.description}>
        {(control) => (
          <textarea
            {...control}
            name="description"
            rows={5}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        )}
      </Field>
      <Field id="status" label="Statut" error={errors.fields.status}>
        {(control) => (
          <select
            {...control}
            name="status"
            value={status}
            onChange={(event) => setStatus(toStatus(event.target.value) ?? status)}
          >
            {TASK_STATUSES.map((value) => (
              <option key={value} value={value}>
                {STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field id="priority" label="Priorité" error={errors.fields.priority}>
        {(control) => (
          <select
            {...control}
            name="priority"
            value={priority}
            onChange={(event) => setPriority(toPriority(event.target.value) ?? priority)}
          >
            {TASK_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {PRIORITY_LABELS[value]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field id="dueDate" label="Échéance (facultative)" error={errors.fields.dueDate}>
        {(control) => (
          <input
            {...control}
            ref={dateInput}
            type="date"
            name="dueDate"
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
          />
        )}
      </Field>
      {labelGone && <Alert tone="info">{LABEL_GONE}</Alert>}
      <LabelPicker
        mode={task === null ? 'create' : 'edit'}
        state={labels}
        selected={labelIds}
        onChange={setLabelIds}
        onRetry={onRetryLabels}
        error={errors.fields.labelIds}
      />
      <div className="actions">
        <button type="submit" className="button" disabled={busy}>
          {busy ? 'Enregistrement…' : task === null ? 'Créer la tâche' : 'Enregistrer'}
        </button>
        <button
          type="button"
          className="button button-secondary"
          disabled={busy}
          onClick={() => navigate(getLastListPath() ?? PATHS.tasks)}
        >
          Annuler
        </button>
      </div>
    </form>
  );
}
