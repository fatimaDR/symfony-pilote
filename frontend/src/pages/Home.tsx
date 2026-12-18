import { Alert } from '../components/Alert';
import { Link } from '../components/Link';
import { Page } from '../components/Page';
import { useNoticeOnce } from '../components/useNotice';
import { PATHS } from '../router';

export function Home({ signedIn }: { signedIn: boolean }) {
  const deleted = useNoticeOnce('deleted');
  return (
    <Page title="Accueil">
      {deleted && <Alert tone="info">Votre compte a été supprimé, avec toutes vos tâches.</Alert>}
      <p>Organisez vos tâches personnelles : chaque utilisateur ne voit que les siennes.</p>
      {signedIn ? (
        <p>
          <Link to={PATHS.tasks} className="button">
            Voir mes tâches
          </Link>
        </p>
      ) : (
        <div className="actions">
          <Link to={PATHS.login} className="button">
            Se connecter
          </Link>
          <Link to={PATHS.register} className="button button-secondary">
            Créer un compte
          </Link>
        </div>
      )}
    </Page>
  );
}
