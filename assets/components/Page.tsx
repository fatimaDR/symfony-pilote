import { useEffect, useRef, type ReactNode } from 'react';

const TITLE_ID = 'page-title';

/** Redonne le focus au titre de la page (après une action qui retire l'élément focalisé). */
export function focusPageTitle(): void {
  document.getElementById(TITLE_ID)?.focus();
}

/** Titre de l'écran : met à jour le titre du document et prend le focus à l'ouverture. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    document.title = `${title} - Mes tâches`;
  }, [title]);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <>
      <h1 id={TITLE_ID} ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </>
  );
}
