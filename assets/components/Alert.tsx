import type { ReactNode } from 'react';

/** Message d'erreur (annoncé tout de suite, focalisable) ou d'information (annoncé poliment). */
export function Alert({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  return tone === 'error' ? (
    <p className="alert alert-error" role="alert" tabIndex={-1} data-form-error="">
      {children}
    </p>
  ) : (
    <p className="alert alert-info" role="status">
      {children}
    </p>
  );
}
