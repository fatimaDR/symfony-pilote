import { logout } from '../api';
import { navigate, PATHS, type Route } from '../router';
import { Link } from './Link';

function isTasksRoute(route: Route): boolean {
  return route.name === 'tasks' || route.name === 'new-task' || route.name === 'task';
}

export function Header({ signedIn, route }: { signedIn: boolean; route: Route }) {
  function handleLogout() {
    // Déconnexion volontaire : pas de « session expirée », pas d'adresse gardée (voir logout).
    logout();
    navigate(PATHS.login, { replace: true });
  }

  function current(active: boolean): 'page' | undefined {
    return active ? 'page' : undefined;
  }

  return (
    <header className="site-header">
      <Link to={PATHS.home} className="brand">
        Mes tâches
      </Link>
      <nav aria-label="Navigation principale">
        {signedIn ? (
          <>
            <Link to={PATHS.tasks} aria-current={current(isTasksRoute(route))}>
              Liste
            </Link>
            <Link to={PATHS.labels} aria-current={current(route.name === 'labels')}>
              Étiquettes
            </Link>
            <Link to={PATHS.account} aria-current={current(route.name === 'account')}>
              Mon compte
            </Link>
            <button type="button" className="link-button" onClick={handleLogout}>
              Se déconnecter
            </button>
          </>
        ) : (
          <>
            <Link to={PATHS.login} aria-current={current(route.name === 'login')}>
              Connexion
            </Link>
            <Link to={PATHS.register} aria-current={current(route.name === 'register')}>
              Inscription
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
