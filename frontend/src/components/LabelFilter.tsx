import { PATHS } from '../router';
import { LABEL_MAX_IN_FILTER, type LabelSummary } from '../types';
import { Link } from './Link';
import type { LoadState } from './useLoad';

interface LabelFilterProps {
  state: LoadState<LabelSummary[]>;
  /** Identifiants du filtre actif, dans l'ordre de l'adresse. */
  selected: readonly number[];
  onToggle: (ids: number[]) => void;
  onRemove: (id: number) => void;
  onRetry: () => void;
}

/** Filtre ET par étiquettes : cases à cocher, puis la liste des filtres actifs avec « Retirer ». */
export function LabelFilter({ state, selected, onToggle, onRemove, onRetry }: LabelFilterProps) {
  const known = new Map((state.kind === 'ready' ? state.data : []).map((label) => [label.id, label.name]));
  const full = selected.length >= LABEL_MAX_IN_FILTER;

  if (state.kind === 'ready' && state.data.length === 0 && selected.length === 0) {
    return (
      <p className="link-note">
        Vous n'avez encore aucune étiquette. <Link to={PATHS.labels}>Créer des étiquettes</Link>
      </p>
    );
  }

  return (
    <fieldset aria-busy={state.kind === 'loading'}>
      <legend>Filtrer par étiquettes ({LABEL_MAX_IN_FILTER} au plus)</legend>
      <p className="hint">Seules les tâches qui portent toutes les étiquettes cochées sont affichées.</p>
      {state.kind === 'loading' && <p role="status">Chargement des étiquettes…</p>}
      {state.kind === 'failed' && (
        <>
          <p>Les étiquettes n'ont pas pu être chargées.</p>
          <button type="button" className="button button-secondary" onClick={onRetry}>
            Réessayer
          </button>
        </>
      )}
      {state.kind === 'ready' && state.data.length > 0 && (
        <ul className="checkbox-list">
          {state.data.map((label) => {
            const checked = selected.includes(label.id);
            return (
              <li key={label.id}>
                <label className="checkbox-option">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={full && !checked}
                    onChange={(event) =>
                      onToggle(event.target.checked ? [...selected, label.id] : selected.filter((id) => id !== label.id))
                    }
                  />
                  <span>{label.name}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {full && <p className="hint">Vous avez atteint le maximum de {LABEL_MAX_IN_FILTER} étiquettes dans le filtre.</p>}
      {selected.length > 0 && (
        <>
          <p>Filtres actifs :</p>
          <ul className="label-filter-active">
            {selected.map((id) => {
              // Liste prête sans cet identifiant : on ne prétend rien (supprimée, ou d'un autre compte). Sinon, le nom n'est pas encore connu.
              const name = known.get(id) ?? (state.kind === 'ready' ? 'Étiquette inconnue' : `Étiquette n° ${id}`);
              return (
                <li key={id}>
                  <span className="label-tag">{name}</span>
                  <button
                    type="button"
                    className="button button-secondary"
                    aria-label={`Retirer le filtre ${name}`}
                    onClick={() => onRemove(id)}
                  >
                    Retirer
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </fieldset>
  );
}
