// Chargement d'une ressource : requête précédente annulée, réponse périmée jamais affichée.

import { useEffect, useRef, useState } from 'react';
import type { ApiFailure, ApiResult } from '../api';

export type LoadState<T> =
  | { kind: 'loading' }
  | { kind: 'ready'; data: T }
  | { kind: 'failed'; failure: ApiFailure };

const LOADING = { kind: 'loading' } as const;

/**
 * Recharge quand `key` change ou après reload(). Un résultat « aborted » de load
 * laisse l'état en chargement (load a changé d'adresse, une nouvelle clé suit).
 */
export function useLoad<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<ApiResult<T>>,
): { state: LoadState<T>; reload: () => void } {
  const [state, setState] = useState<LoadState<T>>(LOADING);
  const [attempt, setAttempt] = useState(0);
  const latestLoad = useRef(load);
  latestLoad.current = load;

  useEffect(() => {
    const controller = new AbortController();
    setState(LOADING);
    void latestLoad.current(controller.signal).then((result) => {
      if (controller.signal.aborted || result.kind === 'aborted') {
        return;
      }
      setState(result.kind === 'ok' ? { kind: 'ready', data: result.data } : { kind: 'failed', failure: result });
    });
    return () => controller.abort();
  }, [key, attempt]);

  return { state, reload: () => setAttempt((value) => value + 1) };
}
