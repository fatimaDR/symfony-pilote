import { PATHS } from '../router';
import { Link } from './Link';
import { Page } from './Page';

export function NotFound() {
  return (
    <Page title="Page introuvable">
      <p>Cette page n'existe pas.</p>
      <p className="switch">
        <Link to={PATHS.home}>Retour à l'accueil</Link>
      </p>
    </Page>
  );
}
