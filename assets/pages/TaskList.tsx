import { useEffect, useRef, useState } from 'react';
import { deleteTask, listTasks, type ApiResult } from '../api';
import { Alert } from '../components/Alert';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { failureMessage } from '../components/formErrors';
import { plural, STATUS_LABELS } from '../components/labels';
import { Link } from '../components/Link';
import { Page } from '../components/Page';
import { Pagination } from '../components/Pagination';
import { StatusFilter } from '../components/StatusFilter';
import { TaskRow } from '../components/TaskRow';
import { useLoad } from '../components/useLoad';
import { useSubmit } from '../components/useSubmit';
import { navigate, PATHS, tasksPath } from '../router';
import { setLastListPath } from '../session';
import type { Task, TaskPage, TaskStatus } from '../types';

interface TaskListData {
  list: TaskPage;
  /** Vrai si l'utilisateur a au moins une tâche, filtre ou non (CA62 contre CA63). */
  hasAny: boolean;
}

// Une page vide au-delà de la première ramène à la dernière page non vide.
// Les redirections se font en remplaçant l'entrée d'historique ; elles ne bouclent
// pas, car la page visée est toujours strictement plus petite.
async function loadTasks(
  status: TaskStatus | null,
  page: number,
  signal: AbortSignal,
  onRedirect: () => void,
): Promise<ApiResult<TaskListData>> {
  const result = await listTasks({ status, page }, signal);
  if (signal.aborted) {
    return { kind: 'aborted' };
  }
  if (result.kind === 'invalid' && page > 1) {
    onRedirect();
    navigate(tasksPath(status, 1), { replace: true });
    return { kind: 'aborted' };
  }
  if (result.kind !== 'ok') {
    return result;
  }
  const { items, total, perPage } = result.data;
  if (items.length === 0 && (page > 1 || total > 0)) {
    const lastPage = perPage > 0 ? Math.max(1, Math.ceil(total / perPage)) : 1;
    if (lastPage < page) {
      onRedirect();
      navigate(tasksPath(status, lastPage), { replace: true });
      return { kind: 'aborted' };
    }
    return { kind: 'error' };
  }
  if (items.length > 0 || status === null) {
    return { kind: 'ok', data: { list: result.data, hasAny: total > 0 } };
  }
  const all = await listTasks({ status: null, page: 1 }, signal);
  return all.kind === 'ok' ? { kind: 'ok', data: { list: result.data, hasAny: all.data.total > 0 } } : all;
}

function Summary({ total, status }: { total: number; status: TaskStatus | null }) {
  const count = `${total} ${plural(total, 'tâche', 'tâches')}`;
  return <p>{status === null ? count : `${count} avec le statut « ${STATUS_LABELS[status]} »`}</p>;
}

export function TaskList({ status, page }: { status: TaskStatus | null; page: number }) {
  // Vrai quand la page change par redirection (CA64) : le message de suppression reste alors affiché.
  const redirected = useRef(false);
  const { state, reload } = useLoad(`${status ?? 'all'}:${page}`, (signal) =>
    loadTasks(status, page, signal, () => {
      redirected.current = true;
    }),
  );
  const [target, setTarget] = useState<Task | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, submit } = useSubmit();
  const results = useRef<HTMLHeadingElement>(null);
  const focusResults = useRef(false);

  useEffect(() => {
    setLastListPath(tasksPath(status, page));
    // Précédent ou suivant du navigateur : ni ancien message ni dialogue ouvert sur une autre liste.
    if (redirected.current) {
      redirected.current = false;
      return;
    }
    setNotice(null);
    setTarget(null);
    setDeleteError(null);
  }, [status, page]);

  // Après un changement de page ou une suppression, le focus revient sur les résultats.
  useEffect(() => {
    if (state.kind !== 'loading' && focusResults.current) {
      focusResults.current = false;
      results.current?.focus();
    }
  }, [state.kind]);

  function changeList(nextStatus: TaskStatus | null, nextPage: number) {
    focusResults.current = true;
    setNotice(null);
    navigate(tasksPath(nextStatus, nextPage));
  }

  function openDialog(task: Task) {
    setNotice(null);
    setDeleteError(null);
    setTarget(task);
  }

  function confirmDelete(task: Task) {
    setDeleteError(null);
    void submit(async (signal) => {
      const result = await deleteTask(task.id, signal);
      if (result.kind === 'aborted' || result.kind === 'session-expired') {
        return;
      }
      if (result.kind === 'ok' || result.kind === 'not-found') {
        setNotice(result.kind === 'ok' ? 'Tâche supprimée.' : 'Tâche introuvable. La liste a été actualisée.');
        setTarget(null);
        focusResults.current = true;
        reload();
      } else {
        setDeleteError(failureMessage(result));
      }
    });
  }

  return (
    <Page title="Mes tâches">
      <p>
        <Link to={PATHS.newTask} className="button">
          Nouvelle tâche
        </Link>
      </p>
      <StatusFilter status={status} onChange={(next) => changeList(next, 1)} />
      {notice !== null && <Alert tone="info">{notice}</Alert>}
      <section aria-labelledby="results-title" aria-busy={state.kind === 'loading'}>
        <h2 id="results-title" ref={results} tabIndex={-1}>
          Résultats
        </h2>
        {state.kind === 'loading' && <p role="status">Chargement des tâches…</p>}
        {state.kind === 'failed' && (
          <>
            <Alert tone="error">{failureMessage(state.failure)}</Alert>
            <button type="button" className="button" onClick={() => {
                results.current?.focus(); // le bouton disparaît pendant le chargement
                reload();
              }}
            >
              Réessayer
            </button>
          </>
        )}
        {state.kind === 'ready' && state.data.list.items.length === 0 && (
          <>
            {state.data.hasAny ? (
              <>
                <p>Aucune tâche avec ce statut.</p>
                <button type="button" className="button button-secondary" onClick={() => changeList(null, 1)}>
                  Retirer le filtre
                </button>
              </>
            ) : (
              <>
                <p>Vous n'avez encore aucune tâche.</p>
                <Link to={PATHS.newTask} className="button">
                  Créer ma première tâche
                </Link>
              </>
            )}
          </>
        )}
        {state.kind === 'ready' && state.data.list.items.length > 0 && (
          <>
            <Summary total={state.data.list.total} status={status} />
            <ul className="tasks">
              {state.data.list.items.map((task) => (
                <TaskRow key={task.id} task={task} onDelete={openDialog} />
              ))}
            </ul>
            <Pagination
              page={state.data.list.page}
              lastPage={Math.max(1, Math.ceil(state.data.list.total / state.data.list.perPage))}
              onChange={(next) => changeList(status, next)}
            />
          </>
        )}
      </section>
      {target !== null && (
        <ConfirmDialog
          title="Supprimer cette tâche ?"
          confirmLabel="Supprimer"
          busy={busy}
          error={deleteError}
          onConfirm={() => confirmDelete(target)}
          onCancel={() => setTarget(null)}
        >
          <p>
            Voulez-vous supprimer la tâche <strong className="quoted">« {target.title} »</strong> ? Cette action est
            définitive.
          </p>
        </ConfirmDialog>
      )}
    </Page>
  );
}
