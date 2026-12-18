import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { createLabel, deleteLabel, listLabels, renameLabel } from '../api';
import { Alert } from '../components/Alert';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Field } from '../components/Field';
import { errorsFromFailure, failureMessage, NO_ERRORS, type FormErrors } from '../components/formErrors';
import { plural } from '../components/labels';
import { Link } from '../components/Link';
import { Page } from '../components/Page';
import type { LoadState } from '../components/useLoad';
import { useFocusFirstError, useSubmit } from '../components/useSubmit';
import { PATHS } from '../router';
import { LABEL_MAX_PER_OWNER, type LabelSummary } from '../types';

const FIELDS = ['name'] as const;
const NOT_FOUND = 'Étiquette introuvable.';
// Ajouté seulement quand la relecture de la liste a réussi.
const NOT_FOUND_REFRESHED = 'Étiquette introuvable. La liste a été actualisée.';

function taskCountText(count: number): string {
  return `${count} ${plural(count, 'tâche', 'tâches')}`;
}

/** Erreurs qui ne se montrent pas : la session expirée est gérée par l'application. */
function isSilent(kind: string): boolean {
  return kind === 'aborted' || kind === 'session-expired';
}

interface CreateFormProps {
  onCreated: (label: LabelSummary) => void;
}

function CreateForm({ onCreated }: CreateFormProps) {
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [attempt, setAttempt] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const { busy, submit } = useSubmit();
  useFocusFirstError(form, attempt);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors(NO_ERRORS);
    void submit(async (signal) => {
      const result = await createLabel(name, signal);
      if (result.kind === 'ok') {
        setName('');
        onCreated(result.data);
        input.current?.focus();
      } else if (!isSilent(result.kind)) {
        // La saisie est conservée ; le message de l'API (422, 409) s'affiche près du champ.
        setErrors(errorsFromFailure(result, FIELDS));
        setAttempt((value) => value + 1);
      }
    });
  }

  return (
    <form ref={form} noValidate onSubmit={handleSubmit} aria-labelledby="create-title">
      <h2 id="create-title">Nouvelle étiquette</h2>
      {errors.general !== null && <Alert tone="error">{errors.general}</Alert>}
      <Field id="label-name" label="Nom" hint="30 caractères au plus." error={errors.fields.name}>
        {(control) => (
          <input
            {...control}
            ref={input}
            type="text"
            name="name"
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
      <button type="submit" className="button" disabled={busy}>
        {busy ? 'Création…' : "Créer l'étiquette"}
      </button>
    </form>
  );
}

interface RowProps {
  label: LabelSummary;
  onRenamed: (label: LabelSummary) => void;
  onMissing: () => void;
  onDelete: (label: LabelSummary) => void;
}

function LabelRow({ label, onRenamed, onMissing, onDelete }: RowProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(label.name);
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [attempt, setAttempt] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const { busy, submit } = useSubmit();
  useFocusFirstError(form, attempt);

  // Entrée en renommage : focus sur le champ. Sortie : focus sur « Renommer ».
  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      renameButton.current?.focus();
    }
  }, [editing]);

  function startEditing() {
    setName(label.name);
    setErrors(NO_ERRORS);
    setEditing(true);
  }

  function stopEditing() {
    returnFocus.current = true;
    setErrors(NO_ERRORS);
    setName(label.name);
    setEditing(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && !busy) {
      event.preventDefault();
      stopEditing();
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors(NO_ERRORS);
    void submit(async (signal) => {
      const result = await renameLabel(label.id, name, signal);
      if (result.kind === 'ok') {
        returnFocus.current = true;
        setEditing(false);
        onRenamed(result.data);
      } else if (result.kind === 'not-found') {
        onMissing();
      } else if (!isSilent(result.kind)) {
        setErrors(errorsFromFailure(result, FIELDS));
        setAttempt((value) => value + 1);
      }
    });
  }

  if (editing) {
    return (
      <li className="label-item">
        <form ref={form} noValidate onSubmit={handleSubmit} className="label-rename">
          {errors.general !== null && <Alert tone="error">{errors.general}</Alert>}
          <Field id={`rename-${label.id}`} label={`Nouveau nom de l'étiquette « ${label.name} »`} error={errors.fields.name}>
            {(control) => (
              <input
                {...control}
                ref={input}
                type="text"
                name="name"
                autoComplete="off"
                value={name}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={handleKeyDown}
              />
            )}
          </Field>
          <div className="actions">
            <button type="submit" className="button" disabled={busy}>
              {busy ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            <button type="button" className="button button-secondary" disabled={busy} onClick={stopEditing}>
              Annuler
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="label-item">
      <span className="label-name">{label.name}</span>
      <span className="label-count">{taskCountText(label.taskCount)}</span>
      <div className="actions">
        <button
          ref={renameButton}
          type="button"
          className="button button-secondary"
          aria-label={`Renommer l'étiquette ${label.name}`}
          onClick={startEditing}
        >
          Renommer
        </button>
        <button
          type="button"
          className="button button-secondary button-quiet-danger"
          aria-label={`Supprimer l'étiquette ${label.name}`}
          onClick={() => onDelete(label)}
        >
          Supprimer
        </button>
      </div>
    </li>
  );
}

export function Labels() {
  const [state, setState] = useState<LoadState<LabelSummary[]>>({ kind: 'loading' });
  const [notice, setNotice] = useState<string | null>(null);
  const [target, setTarget] = useState<LabelSummary | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const lifetime = useRef<AbortController | null>(null);
  const latestRead = useRef(0);
  const isReady = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { busy, submit } = useSubmit();

  // Relit la liste. En relecture discrète (quiet), l'écran garde ce qu'il affiche et un échec est ignoré.
  async function read(quiet: boolean) {
    const signal = lifetime.current?.signal;
    if (signal === undefined) {
      return;
    }
    const sequence = ++latestRead.current;
    // Discrète seulement si l'écran affiche déjà une liste ; sinon un échec resterait sur « Chargement ».
    const discreet = quiet && isReady.current;
    if (!discreet) {
      isReady.current = false;
      setState({ kind: 'loading' });
    }
    const result = await listLabels(signal);
    if (signal.aborted || sequence !== latestRead.current || result.kind === 'aborted') {
      return;
    }
    if (result.kind === 'ok') {
      isReady.current = true;
      setState({ kind: 'ready', data: result.data });
      setNotice((current) => (current === NOT_FOUND ? NOT_FOUND_REFRESHED : current));
    } else if (!discreet) {
      setState({ kind: 'failed', failure: result });
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void read(false);
    return () => controller.abort();
    // read ne dépend que de refs : un seul chargement à l'ouverture.
  }, []);

  // Après une suppression ou un 404, la ligne focalisée a disparu : le focus revient sur le titre de la liste.
  useEffect(() => {
    if (focusRequest > 0) {
      heading.current?.focus();
    }
  }, [focusRequest]);

  function patch(update: (items: LabelSummary[]) => LabelSummary[]) {
    setState((current) => (current.kind === 'ready' ? { kind: 'ready', data: update(current.data) } : current));
  }

  function handleCreated(label: LabelSummary) {
    setNotice(`Étiquette « ${label.name} » créée.`);
    patch((items) => [...items, label]);
    void read(true);
  }

  function handleRenamed(label: LabelSummary) {
    setNotice(`Étiquette renommée en « ${label.name} ».`);
    patch((items) => items.map((item) => (item.id === label.id ? label : item)));
    void read(true);
  }

  function handleMissing() {
    setNotice(NOT_FOUND);
    setTarget(null);
    setFocusRequest((value) => value + 1);
    void read(true);
  }

  function openDialog(label: LabelSummary) {
    setNotice(null);
    setDeleteError(null);
    setTarget(label);
  }

  function confirmDelete(label: LabelSummary) {
    setDeleteError(null);
    void submit(async (signal) => {
      const result = await deleteLabel(label.id, signal);
      if (isSilent(result.kind)) {
        return;
      }
      if (result.kind === 'ok') {
        setNotice(`Étiquette « ${label.name} » supprimée.`);
        patch((items) => items.filter((item) => item.id !== label.id));
        setTarget(null);
        setFocusRequest((value) => value + 1);
        void read(true);
      } else if (result.kind === 'not-found') {
        handleMissing();
      } else {
        setDeleteError(failureMessage(result));
      }
    });
  }

  const items = state.kind === 'ready' ? state.data : [];

  return (
    <Page title="Étiquettes">
      <p className="privacy-note">
        Les étiquettes servent à classer vos tâches. Évitez d'y écrire des données sensibles (par exemple de santé) ou
        le nom d'une personne : le nom d'une étiquette est enregistré tel que vous le saisissez.{' '}
        <Link to={PATHS.privacy}>Données personnelles</Link>
      </p>
      <CreateForm onCreated={handleCreated} />
      {notice !== null && <Alert tone="info">{notice}</Alert>}
      <section aria-labelledby="labels-title" aria-busy={state.kind === 'loading'}>
        <h2 id="labels-title" ref={heading} tabIndex={-1}>
          Mes étiquettes
        </h2>
        {state.kind === 'loading' && <p role="status">Chargement des étiquettes…</p>}
        {state.kind === 'failed' && (
          <>
            <Alert tone="error">{failureMessage(state.failure)}</Alert>
            <button
              type="button"
              className="button"
              onClick={() => {
                heading.current?.focus(); // le bouton disparaît pendant le chargement
                void read(false);
              }}
            >
              Réessayer
            </button>
          </>
        )}
        {state.kind === 'ready' && items.length === 0 && <p>Vous n'avez encore aucune étiquette.</p>}
        {state.kind === 'ready' && items.length >= LABEL_MAX_PER_OWNER && (
          <Alert tone="info">
            Vous avez atteint le maximum de {LABEL_MAX_PER_OWNER} étiquettes. Supprimez-en une pour en créer une autre.
          </Alert>
        )}
        {state.kind === 'ready' && items.length > 0 && (
          <ul className="label-list">
            {items.map((label) => (
              <LabelRow
                key={label.id}
                label={label}
                onRenamed={handleRenamed}
                onMissing={handleMissing}
                onDelete={openDialog}
              />
            ))}
          </ul>
        )}
      </section>
      {target !== null && (
        <ConfirmDialog
          title="Supprimer cette étiquette ?"
          confirmLabel="Supprimer"
          busy={busy}
          error={deleteError}
          onConfirm={() => confirmDelete(target)}
          onCancel={() => setTarget(null)}
        >
          <p>
            Supprimer l'étiquette <strong className="quoted">« {target.name} »</strong> ?{' '}
            {target.taskCount === 0
              ? "Elle n'est attachée à aucune tâche."
              : `Elle est attachée à ${taskCountText(target.taskCount)}, ${
                  target.taskCount > 1 ? 'qui seront conservées' : 'qui sera conservée'
                } sans cette étiquette.`}
          </p>
        </ConfirmDialog>
      )}
    </Page>
  );
}
