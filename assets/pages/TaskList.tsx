import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { deleteTask, listLabels, listTasks, type ApiResult } from '../api';
import { Alert } from '../components/Alert';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { failureMessage } from '../components/formErrors';
import { plural, STATUS_LABELS } from '../components/labels';
import { LabelFilter } from '../components/LabelFilter';
import { Link } from '../components/Link';
import { Page } from '../components/Page';
import { Pagination } from '../components/Pagination';
import { StatusFilter } from '../components/StatusFilter';
import { TaskRow } from '../components/TaskRow';
import { useLoad } from '../components/useLoad';
import { useSubmit } from '../components/useSubmit';
import { getRoute, navigate, PATHS, subscribe, tasksPath } from '../router';
import { setLastListPath } from '../session';
import type { LabelSummary, Task, TaskPage, TaskStatus } from '../types';

interface TaskListData {
  list: TaskPage;
  /** Vrai si l'utilisateur a au moins une tâche, filtre ou non (CA62 contre CA63). */
  hasAny: boolean;
}

interface LoadHooks {
  onRedirect: () => void;
  /** Nombre d'étiquettes du filtre qui n'existent plus (CA175). */
  onMissingLabels: (count: number) => void;
}

// Une page vide au-delà de la première ramène à la dernière page non vide.
// Les redirections se font en remplaçant l'entrée d'historique ; elles ne bouclent
// pas, car la page visée est toujours strictement plus petite, et un filtre ne perd jamais que des étiquettes.
async function loadTasks(
  status: TaskStatus | null,
  labels: readonly number[],
  page: number,
  signal: AbortSignal,
  hooks: LoadHooks,
): Promise<ApiResult<TaskListData>> {
  const result = await listTasks({ status, labels, page }, signal);
  if (signal.aborted) {
    return { kind: 'aborted' };
  }
  // CA175, avant le retour à la page 1 : un 422 peut venir d'une étiquette supprimée entre-temps.
  if (result.kind === 'invalid' && labels.length > 0) {
    const current = await listLabels(signal);
    if (signal.aborted) {
      return { kind: 'aborted' };
    }
    if (current.kind === 'ok') {
      const existing = new Set(current.data.map((label) => label.id));
      const kept = labels.filter((id) => existing.has(id));
      if (kept.length < labels.length) {
        hooks.onMissingLabels(labels.length - kept.length);
        navigate(tasksPath(status, kept, 1), { replace: true });
        return { kind: 'aborted' };
      }
    }
  }
  if (result.kind === 'invalid' && page > 1) {
    hooks.onRedirect();
    navigate(tasksPath(status, labels, 1), { replace: true });
    return { kind: 'aborted' };
  }
  if (result.kind !== 'ok') {
    return result;
  }
  const { items, total, perPage } = result.data;
  if (items.length === 0 && (page > 1 || total > 0)) {
    const lastPage = perPage > 0 ? Math.max(1, Math.ceil(total / perPage)) : 1;
    if (lastPage < page) {
      hooks.onRedirect();
      navigate(tasksPath(status, labels, lastPage), { replace: true });
      return { kind: 'aborted' };
    }
    return { kind: 'error' };
  }
  if (items.length > 0 || (status === null && labels.length === 0)) {
    return { kind: 'ok', data: { list: result.data, hasAny: total > 0 } };
  }
  const all = await listTasks({ status: null, page: 1 }, signal);
  return all.kind === 'ok' ? { kind: 'ok', data: { list: result.data, hasAny: all.data.total > 0 } } : all;
}

function filterText(status: TaskStatus | null, labelCount: number): string {
  const parts: string[] = [];
  if (status !== null) {
    parts.push(`le statut « ${STATUS_LABELS[status]} »`);
  }
  if (labelCount > 0) {
    parts.push(labelCount > 1 ? 'ces étiquettes' : 'cette étiquette');
  }
  return parts.join(' et ');
}

function summaryText(total: number, status: TaskStatus | null, labelCount: number): string {
  const count = `${total} ${plural(total, 'tâche', 'tâches')}`;
  return status === null && labelCount === 0 ? count : `${count} avec ${filterText(status, labelCount)}`;
}

function emptyText(status: TaskStatus | null, labelCount: number): string {
  // Statut seul : « ce statut » ; avec étiquettes, la phrase nomme les deux filtres.
  return labelCount === 0 ? 'Aucune tâche avec ce statut.' : `Aucune tâche avec ${filterText(status, labelCount)}.`;
}

const NO_LABELS: number[] = [];

export function TaskList({ status, page }: { status: TaskStatus | null; page: number }) {
  // Vrai quand la page change par redirection (CA64) : le message de suppression reste alors affiché.
  const redirected = useRef(false);
  // L'adresse porte les étiquettes du filtre ; App ne transmet que le statut et la page.
  const route = useSyncExternalStore(subscribe, getRoute);
  const labels = route.name === 'tasks' ? route.labels : NO_LABELS;
  const labelsKey = labels.join(',');
  const labelChoices = useLoad<LabelSummary[]>('labels', listLabels);
  const { state, reload } = useLoad(`${status ?? 'all'}:${labelsKey}:${page}`, (signal) =>
    loadTasks(status, labels, page, signal, {
      onRedirect: () => {
        redirected.current = true;
      },
      onMissingLabels: (count) => {
        redirected.current = true;
        setNotice(
          count > 1
            ? "Ces étiquettes n'existent plus. Les filtres correspondants ont été retirés."
            : "Cette étiquette n'existe plus. Le filtre correspondant a été retiré.",
        );
        labelChoices.reload();
      },
    }),
  );
  const [target, setTarget] = useState<Task | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, submit } = useSubmit();
  const results = useRef<HTMLHeadingElement>(null);
  const focusResults = useRef(false);

  useEffect(() => {
    setLastListPath(tasksPath(status, labels, page));
    // Précédent ou suivant du navigateur : ni ancien message ni dialogue ouvert sur une autre liste.
    if (redirected.current) {
      redirected.current = false;
      return;
    }
    setNotice(null);
    setTarget(null);
    setDeleteError(null);
    // labels est lu par sa clé : le tableau change d'identité seulement quand l'adresse change.
  }, [status, labelsKey, page]);

  // Après un changement de page ou une suppression, le focus revient sur les résultats.
  useEffect(() => {
    if (state.kind !== 'loading' && focusResults.current) {
      focusResults.current = false;
      results.current?.focus();
    }
  }, [state.kind]);

  function changeList(nextStatus: TaskStatus | null, nextLabels: readonly number[], nextPage: number, moveFocus = true) {
    // Cocher une case garde le focus sur la case : seul un bouton qui disparaît ramène le focus aux résultats.
    focusResults.current = moveFocus;
    setNotice(null);
    navigate(tasksPath(nextStatus, nextLabels, nextPage));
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
      <StatusFilter status={status} onChange={(next) => changeList(next, labels, 1)} />
      <LabelFilter
        state={labelChoices.state}
        selected={labels}
        onToggle={(ids) => changeList(status, ids, 1, false)}
        onRemove={(id) =>
          changeList(
            status,
            labels.filter((value) => value !== id),
            1,
          )
        }
        onRetry={labelChoices.reload}
      />
      {notice !== null && <Alert tone="info">{notice}</Alert>}
      <section aria-labelledby="results-title" aria-busy={state.kind === 'loading'}>
        <h2 id="results-title" ref={results} tabIndex={-1}>
          Résultats
        </h2>
        <p role="status">
          {state.kind === 'loading' && 'Chargement des tâches…'}
          {state.kind === 'ready' && state.data.list.items.length > 0 && summaryText(state.data.list.total, status, labels.length)}
          {state.kind === 'ready' && state.data.list.items.length === 0 && state.data.hasAny && emptyText(status, labels.length)}
        </p>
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
              <button type="button" className="button button-secondary" onClick={() => changeList(null, NO_LABELS, 1)}>
                {status !== null && labels.length > 0 ? 'Retirer les filtres' : 'Retirer le filtre'}
              </button>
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
            <ul className="tasks">
              {state.data.list.items.map((task) => (
                <TaskRow key={task.id} task={task} onDelete={openDialog} />
              ))}
            </ul>
            <Pagination
              page={state.data.list.page}
              lastPage={Math.max(1, Math.ceil(state.data.list.total / state.data.list.perPage))}
              onChange={(next) => changeList(status, labels, next)}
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
