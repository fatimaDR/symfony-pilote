import { useState } from 'react';
import { getTask, listLabels } from '../api';
import { Alert } from '../components/Alert';
import { failureMessage } from '../components/formErrors';
import { Link } from '../components/Link';
import { focusPageTitle, Page } from '../components/Page';
import { TaskEditor } from '../components/TaskEditor';
import { useLoad } from '../components/useLoad';
import { PATHS } from '../router';
import { getLastListPath } from '../session';
import type { LabelSummary, Task } from '../types';

export function MissingTask() {
  return (
    <Page title="Tâche introuvable">
      <p>Cette tâche n'existe pas ou n'est plus disponible.</p>
      <p>
        <Link to={getLastListPath() ?? PATHS.tasks} className="button">
          Retour à la liste
        </Link>
      </p>
    </Page>
  );
}

function EditTask({ id }: { id: number }) {
  const { state, reload } = useLoad<Task>(String(id), (signal) => getTask(id, signal));
  const labels = useLoad<LabelSummary[]>('labels', listLabels);
  const [missing, setMissing] = useState(false);

  if (missing || (state.kind === 'failed' && state.failure.kind === 'not-found')) {
    return <MissingTask />;
  }
  return (
    <Page title="Modifier la tâche">
      {state.kind === 'loading' && <p role="status">Chargement de la tâche…</p>}
      {state.kind === 'failed' && (
        <>
          <Alert tone="error">{failureMessage(state.failure)}</Alert>
          <button type="button" className="button" onClick={() => {
              focusPageTitle(); // le bouton disparaît pendant le chargement
              reload();
            }}>
            Réessayer
          </button>
        </>
      )}
      {state.kind === 'ready' && (
        <TaskEditor
          task={state.data}
          onMissing={() => setMissing(true)}
          labels={labels.state}
          onRetryLabels={labels.reload}
        />
      )}
    </Page>
  );
}

function NewTask() {
  const labels = useLoad<LabelSummary[]>('labels', listLabels);
  return (
    <Page title="Nouvelle tâche">
      <TaskEditor task={null} onMissing={() => undefined} labels={labels.state} onRetryLabels={labels.reload} />
    </Page>
  );
}

/** Création (taskId null) ou modification d'une tâche. */
export function TaskForm({ taskId }: { taskId: number | null }) {
  return taskId === null ? <NewTask /> : <EditTask id={taskId} />;
}
