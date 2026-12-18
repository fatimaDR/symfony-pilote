import { PATHS } from '../router';
import { LABEL_MAX_PER_TASK, type LabelSummary } from '../types';
import { Alert } from './Alert';
import { Link } from './Link';
import type { LoadState } from './useLoad';

interface LabelPickerProps {
  /** Étiquettes du compte, telles que l'API les a rendues. */
  state: LoadState<LabelSummary[]>;
  /** Création : un échec de chargement n'a rien à préserver, la tâche est créée sans étiquette. */
  mode: 'create' | 'edit';
  selected: readonly number[];
  onChange: (ids: number[]) => void;
  /** Relance le chargement des étiquettes après un échec. */
  onRetry: () => void;
  error?: string;
}

const GROUP = 'label-picker';

/** Groupe de cases à cocher : une par étiquette du compte. */
export function LabelPicker({ state, mode, selected, onChange, onRetry, error }: LabelPickerProps) {
  const hintId = `${GROUP}-hint`;
  const errorId = error === undefined ? undefined : `${GROUP}-error`;
  const describedBy = [hintId, errorId].filter((value) => value !== undefined).join(' ');

  function toggle(id: number, checked: boolean) {
    onChange(checked ? [...selected, id] : selected.filter((value) => value !== id));
  }

  return (
    <fieldset aria-describedby={describedBy} aria-busy={state.kind === 'loading'}>
      <legend>Étiquettes ({LABEL_MAX_PER_TASK} au plus)</legend>
      <p id={hintId} className="hint">
        Vous pouvez cocher {LABEL_MAX_PER_TASK} étiquettes au plus pour une tâche.
      </p>
      {state.kind === 'loading' && <p role="status">Chargement des étiquettes…</p>}
      {state.kind === 'failed' && (
        <>
          <Alert tone="info">
            Les étiquettes n'ont pas pu être chargées.{' '}
            {mode === 'create'
              ? 'La tâche sera créée sans étiquette.'
              : 'Si vous enregistrez maintenant, les étiquettes de la tâche ne seront pas modifiées.'}
          </Alert>
          <button type="button" className="button button-secondary" onClick={onRetry}>
            Réessayer
          </button>
        </>
      )}
      {state.kind === 'ready' && state.data.length === 0 && (
        <p className="link-note">
          Vous n'avez encore aucune étiquette. <Link to={PATHS.labels}>Créer des étiquettes</Link>
        </p>
      )}
      {state.kind === 'ready' && state.data.length > 0 && (
        <ul className="checkbox-list">
          {state.data.map((label, index) => (
            <li key={label.id}>
              <label className="checkbox-option">
                <input
                  type="checkbox"
                  name="labelIds"
                  value={label.id}
                  checked={selected.includes(label.id)}
                  aria-invalid={error === undefined ? undefined : true}
                  aria-describedby={index === 0 && describedBy !== '' ? describedBy : undefined}
                  onChange={(event) => toggle(label.id, event.target.checked)}
                />
                <span>{label.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {error !== undefined && (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
