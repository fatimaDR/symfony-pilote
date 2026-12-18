import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { NotFound } from './components/NotFound';
import { Account } from './pages/Account';
import { Home } from './pages/Home';
import { Labels } from './pages/Labels';
import { Login } from './pages/Login';
import { PersonalData } from './pages/PersonalData';
import { Register } from './pages/Register';
import { MissingTask, TaskForm } from './pages/TaskForm';
import { TaskList } from './pages/TaskList';
import { getRoute, navigate, PATHS, subscribe as subscribeRoute, type Route } from './router';
import {
  getNotice,
  getSession,
  setRequestedPath,
  subscribe as subscribeSession,
  syncSession,
  takeRequestedPath,
} from './session';

function isProtected(route: Route): boolean {
  return route.name === 'tasks' || route.name === 'new-task' || route.name === 'task' || route.name === 'missing-task' || route.name === 'account' || route.name === 'labels';
}

function isGuestOnly(route: Route): boolean {
  return route.name === 'login' || route.name === 'register';
}

function screenFor(route: Route, signedIn: boolean): ReactNode {
  switch (route.name) {
    case 'home':
      return <Home signedIn={signedIn} />;
    case 'login':
      return <Login />;
    case 'register':
      return <Register />;
    case 'account':
      return <Account />;
    case 'privacy':
      return <PersonalData />;
    case 'labels':
      return <Labels />;
    case 'tasks':
      return <TaskList status={route.status} page={route.page} />;
    case 'new-task':
      return <TaskForm taskId={null} />;
    case 'task':
      return <TaskForm taskId={route.id} />;
    case 'missing-task':
      return <MissingTask />;
    case 'not-found':
      return <NotFound />;
  }
}

export function App() {
  const route = useSyncExternalStore(subscribeRoute, getRoute);
  const session = useSyncExternalStore(subscribeSession, getSession);
  const notice = useSyncExternalStore(subscribeSession, getNotice);
  const signedIn = session !== null;
  const needsLogin = isProtected(route) && !signedIn;
  const alreadyIn = isGuestOnly(route) && signedIn;

  // Page restaurée depuis la mémoire du navigateur : on relit la session.
  useEffect(() => {
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        syncSession();
      }
    }
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  useEffect(() => {
    if (needsLogin) {
      if (notice === 'deleted') {
        navigate(PATHS.home, { replace: true });
      } else {
        // L'adresse demandée reste en mémoire, jamais dans l'URL. Après une expiration, seule la liste
        // (filtre et page compris) est gardée ; un visiteur retrouve n'importe quelle page réservée.
        const keep = notice !== 'expired' || route.name === 'tasks';
        setRequestedPath(keep ? window.location.pathname + window.location.search : null);
        navigate(PATHS.login, { replace: true });
      }
    } else if (alreadyIn) {
      navigate(takeRequestedPath() ?? PATHS.tasks, { replace: true });
    }
  }, [needsLogin, alreadyIn, notice, route.name]);

  // Un autre jeton (session relue sur pageshow) : les écrans repartent de zéro, sans données de l'ancienne session.
  const screenKey = `${session?.token ?? ''}|${route.name === 'task' ? `task-${route.id}` : route.name}`;
  return (
    <>
      <a className="skip-link" href="#main">
        Aller au contenu
      </a>
      <Header signedIn={signedIn} route={route} />
      <main id="main" tabIndex={-1}>
        {needsLogin || alreadyIn ? null : <div key={screenKey}>{screenFor(route, signedIn)}</div>}
      </main>
      <Footer route={route} />
    </>
  );
}
