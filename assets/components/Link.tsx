import type { ComponentProps, MouseEvent } from 'react';
import { navigate } from '../router';

type LinkProps = Omit<ComponentProps<'a'>, 'href'> & { to: string };

/** Lien interne : `to` vient toujours d'une constante ou d'un identifiant numérique. */
export function Link({ to, onClick, ...rest }: LinkProps) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    navigate(to);
  }
  return <a href={to} onClick={handleClick} {...rest} />;
}
