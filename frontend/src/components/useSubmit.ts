// Envoi unique à la fois : garde réelle par ref (le bouton inactif ne suffit pas
// avec Entrée), annulation à la fermeture de l'écran.

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export function useSubmit(): {
  busy: boolean;
  submit: (action: (signal: AbortSignal) => Promise<void>) => Promise<void>;
} {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const submit = useCallback(async (action: (signal: AbortSignal) => Promise<void>) => {
    if (running.current) {
      return;
    }
    running.current = true;
    setBusy(true);
    const current = new AbortController();
    controller.current = current;
    try {
      // Laisse React afficher les erreurs effacées par l'appelant : une même erreur est alors réannoncée.
      await Promise.resolve();
      await action(current.signal);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, submit };
}

/** Après chaque envoi refusé (attempt change) : focus sur le premier champ en erreur, sinon sur l'alerte. */
export function useFocusFirstError(formRef: RefObject<HTMLFormElement | null>, attempt: number): void {
  useEffect(() => {
    if (attempt === 0) {
      return;
    }
    const form = formRef.current;
    const target =
      form?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      form?.querySelector<HTMLElement>('[data-form-error]');
    target?.focus();
  }, [attempt, formRef]);
}
