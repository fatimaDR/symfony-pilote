import { defineConfig, loadEnv } from 'vite';
import { readApiOrigin, securityHeaders } from './config/security.ts';

// Sans @types/node (aucun paquet ajouté) : seule la partie de process utilisée ici est déclarée.
declare const process: { cwd(): string; env: Record<string, string | undefined> };

const HOST = '127.0.0.1';
const PORT = 5173;

export default defineConfig(({ mode }) => {
  // Fichiers d'environnement locaux, complétés (et dominés) par l'environnement du processus.
  const fileEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const apiOrigin = readApiOrigin(process.env.VITE_API_URL ?? fileEnv.VITE_API_URL);

  return {
    base: '/',
    publicDir: 'public',
    define: { __API_ORIGIN__: JSON.stringify(apiOrigin) },
    build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
    server: { host: HOST, port: PORT, strictPort: true, headers: securityHeaders(apiOrigin, 'dev') },
    preview: { host: HOST, port: PORT, strictPort: true, headers: securityHeaders(apiOrigin, 'strict') },
  };
});
