// Refuse de continuer si le serveur n'est pas en environnement de test (ADR 004, essai 4) :
// /_error/500 est une route de développement ; elle doit répondre 404.

const BASE = 'http://127.0.0.1:8001';

export default async function globalSetup(): Promise<void> {
  const response = await fetch(`${BASE}/_error/500`, { redirect: 'manual' });
  if (response.status !== 404) {
    throw new Error(
      `Le serveur ${BASE} répond ${response.status} sur /_error/500 au lieu de 404 : il n'est pas en environnement test. ` +
        'Tests arrêtés pour ne pas toucher la base de développement.',
    );
  }
}
