import { PATHS, type Route } from '../router';
import { Link } from './Link';

export function Footer({ route }: { route: Route }) {
  return (
    <footer className="site-footer">
      <nav aria-label="Informations légales">
        <Link to={PATHS.privacy} aria-current={route.name === 'privacy' ? 'page' : undefined}>
          Données personnelles
        </Link>
      </nav>
    </footer>
  );
}
