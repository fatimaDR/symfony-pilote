import { useEffect, useId, useRef, type ReactNode } from 'react';

interface ConfirmDialogProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Confirmation en <dialog> natif, ouverte avec showModal() à l'affichage du composant :
 * le parent ne l'affiche que pendant la demande. Échap est refusé pendant l'envoi.
 */
export function ConfirmDialog({ title, children, confirmLabel, busy, error, onConfirm, onCancel }: ConfirmDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const errorLine = useRef<HTMLParagraphElement>(null);
  const unmounting = useRef(false);
  const titleId = useId();

  // Les boutons inactifs pendant l'envoi font perdre le focus : on le met sur l'erreur.
  useEffect(() => {
    if (error !== null && !busy) {
      errorLine.current?.focus();
    }
  }, [error, busy]);

  useEffect(() => {
    const element = dialog.current;
    if (element === null) {
      return;
    }
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal();
    return () => {
      unmounting.current = true;
      element.close();
      if (opener?.isConnected === true) {
        opener.focus();
      }
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      // Chrome ferme le dialogue au second Échap malgré preventDefault : pendant l'envoi on le rouvre.
      onClose={() => {
        if (unmounting.current) {
          return;
        }
        if (busy) {
          dialog.current?.showModal();
        } else {
          onCancel();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) {
          onCancel();
        }
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
      {error !== null && (
        <p ref={errorLine} tabIndex={-1} className="alert alert-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>
          Annuler
        </button>
        <button type="button" className="button button-danger" disabled={busy} onClick={onConfirm}>
          {busy ? 'Suppression…' : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
