// Configuration du frontend (CA189 à CA191, CA201, CA202, CA204, CA205) : tests de config/security.ts, sans navigateur.
// Le contrôle des en-têtes lui-même est éprouvé ici : il doit échouer si un en-tête manque ou si connect-src n'a pas l'API.

import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_API_ORIGIN, readApiOrigin, securityHeaders } from '../../config/security.ts';
import { checkPageHeaders } from './en-tetes';

const API = 'http://127.0.0.1:8001';
/** Dossier du frontend, quel que soit le dossier courant du lancement. */
const FRONTEND = resolve(import.meta.dirname, '../..');

function directives(csp: string | undefined): Map<string, string[]> {
  return new Map(
    (csp ?? '').split(';').map((part) => {
      const [name = '', ...values] = part.trim().split(/\s+/);
      return [name, values] as const;
    }),
  );
}

test.describe('readApiOrigin (CA189, CA191)', () => {
  test('CA189 : variable absente, adresse par défaut http://127.0.0.1:8000', () => {
    expect(DEFAULT_API_ORIGIN).toBe('http://127.0.0.1:8000');
    expect(readApiOrigin(undefined)).toBe('http://127.0.0.1:8000');
  });

  test('origines valides acceptées telles quelles', () => {
    for (const value of [API, 'https://api.example.org', 'https://api.example.org:8443', 'http://localhost:8000']) {
      expect(readApiOrigin(value)).toBe(value);
    }
  });

  const invalid: [string, string][] = [
    ['vide', ''],
    ['espaces seuls', '   '],
    ['schéma ftp', 'ftp://127.0.0.1:8000'],
    ['schéma ws', 'ws://127.0.0.1:8000'],
    ['sans schéma', '127.0.0.1:8000'],
    ['mal formée', 'http//127.0.0.1'],
    ['mal formée (hôte vide)', 'http://'],
    ['avec un chemin', 'http://127.0.0.1:8000/api'],
    ['avec barre finale', 'http://127.0.0.1:8000/'],
    ['avec requête', 'http://127.0.0.1:8000?x=1'],
    ['avec fragment', 'http://127.0.0.1:8000#x'],
    ['avec identifiants', 'http://user:pass@127.0.0.1:8000'],
    ['joker', '*'],
  ];
  for (const [label, value] of invalid) {
    test(`CA191 : valeur ${label} (${JSON.stringify(value)}) refusée avec un message qui nomme VITE_API_URL`, () => {
      expect(() => readApiOrigin(value)).toThrow(/VITE_API_URL/);
      expect(() => readApiOrigin(value)).toThrow(/Exemple : VITE_API_URL=http:\/\/127\.0\.0\.1:8000/);
    });
  }

  test('CA191 : vide et absent sont distincts', () => {
    expect(readApiOrigin(undefined)).not.toBe('');
    expect(() => readApiOrigin('')).toThrow();
  });
});

test.describe('securityHeaders (CA201, CA202, CA204)', () => {
  test('CA201 : mode strict, les quatre en-têtes et la CSP exacte avec connect-src modifié', () => {
    expect(securityHeaders(API, 'strict')).toEqual({
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:8001; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    });
  });

  test("CA201 : la CSP stricte n'a ni 'unsafe-inline' ni 'unsafe-eval' ni ws: ni joker", () => {
    const csp = securityHeaders(API, 'strict')['Content-Security-Policy'] ?? '';
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\bws:|\bwss:|\*|\bhttps?:(?!\/\/)|\bdata:|\bblob:/);
  });

  test("CA202 : connect-src vaut exactement 'self' et l'origine de l'API, et suit l'adresse configurée", () => {
    for (const origin of [API, 'http://127.0.0.1:8000', 'https://api.example.org:8443']) {
      for (const mode of ['strict', 'dev'] as const) {
        expect(directives(securityHeaders(origin, mode)['Content-Security-Policy']).get('connect-src')).toEqual(["'self'", origin]);
      }
    }
  });

  test("CA204 : le mode dev n'assouplit que style-src ('unsafe-inline'), script-src et connect-src restent stricts", () => {
    const strict = directives(securityHeaders(API, 'strict')['Content-Security-Policy']);
    const dev = directives(securityHeaders(API, 'dev')['Content-Security-Policy']);
    expect(dev.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(dev.get('script-src')).toEqual(["'self'"]);
    for (const [name, values] of strict) {
      if (name !== 'style-src') {
        expect(dev.get(name), name).toEqual(values);
      }
    }
    expect([...dev.keys()]).toEqual([...strict.keys()]);
    const { 'Content-Security-Policy': _a, ...otherStrict } = securityHeaders(API, 'strict');
    const { 'Content-Security-Policy': _b, ...otherDev } = securityHeaders(API, 'dev');
    expect(otherDev).toEqual(otherStrict);
  });
});

test.describe("Le contrôle des en-têtes échoue quand il le doit (CA205)", () => {
  const good = securityHeaders(API, 'strict');

  test('des en-têtes conformes ne donnent aucun défaut', () => {
    expect(checkPageHeaders(good, API)).toEqual([]);
  });

  for (const name of Object.keys(good)) {
    test(`en-tête ${name} manquant : défaut signalé`, () => {
      const headers: Record<string, string | undefined> = { ...good };
      delete headers[name];
      expect(checkPageHeaders(headers, API)).not.toEqual([]);
    });
  }

  test("connect-src sans l'API : défaut signalé", () => {
    const csp = (good['Content-Security-Policy'] ?? '').replace(` ${API}`, '');
    expect(csp).not.toContain(API);
    expect(checkPageHeaders({ ...good, 'Content-Security-Policy': csp }, API).join(' ')).toContain('connect-src');
  });

  test('connect-src avec un joker, un schéma entier ou une autre origine : défaut signalé', () => {
    for (const extra of ['*', 'https:', 'http://127.0.0.1:9999']) {
      const csp = (good['Content-Security-Policy'] ?? '').replace(`connect-src 'self' ${API}`, `connect-src 'self' ${API} ${extra}`);
      expect(checkPageHeaders({ ...good, 'Content-Security-Policy': csp }, API), extra).not.toEqual([]);
    }
  });

  test("script-src ou style-src assouplis ('unsafe-inline') : défaut signalé", () => {
    const strict = good['Content-Security-Policy'] ?? '';
    expect(checkPageHeaders({ ...good, 'Content-Security-Policy': strict.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'") }, API)).not.toEqual([]);
    expect(checkPageHeaders({ ...good, 'Content-Security-Policy': strict.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'") }, API)).not.toEqual([]);
  });

  test('valeurs fausses (nosniff, no-referrer, no-store) : défaut signalé', () => {
    expect(checkPageHeaders({ ...good, 'X-Content-Type-Options': 'sniff' }, API)).not.toEqual([]);
    expect(checkPageHeaders({ ...good, 'Referrer-Policy': 'origin' }, API)).not.toEqual([]);
    expect(checkPageHeaders({ ...good, 'Cache-Control': 'max-age=3600' }, API)).not.toEqual([]);
  });
});

test.describe('Branchement de vite.config.ts (CA201, CA204)', () => {
  test('server.headers reçoit les en-têtes du mode dev et preview.headers ceux du mode strict, avec l\'origine configurée', async () => {
    const origin = 'http://127.0.0.1:8123';
    const previous = process.env.VITE_API_URL;
    process.env.VITE_API_URL = origin; // la configuration lit d'abord l'environnement du processus
    try {
      const factory = (await import('../../vite.config.ts')).default as unknown as (env: { mode: string; command: string }) => {
        server: { headers: Record<string, string> };
        preview: { headers: Record<string, string> };
      };
      const config = factory({ mode: 'development', command: 'serve' });
      expect(config.server.headers).toEqual(securityHeaders(origin, 'dev'));
      expect(config.preview.headers).toEqual(securityHeaders(origin, 'strict'));
      expect(config.server.headers).not.toEqual(config.preview.headers); // les deux modes diffèrent bien (style-src)
    } finally {
      if (previous === undefined) {
        delete process.env.VITE_API_URL;
      } else {
        process.env.VITE_API_URL = previous;
      }
    }
  });
});

test.describe('Build (CA190, CA191)', () => {
  test("CA190 : le build de test contient l'adresse de l'API configurée (8001) ; aucun chemin /api/ n'est utilisé sans cette origine", () => {
    const assetsDir = resolve(FRONTEND, 'dist-test/assets');
    const assets = readdirSync(assetsDir).filter((name) => name.endsWith('.js'));
    expect(assets.length).toBeGreaterThan(0);
    const code = assets.map((name) => readFileSync(resolve(assetsDir, name), 'utf8')).join('\n');
    expect(code).toContain(API);
    expect(code).not.toContain('VITE_API_URL');
    // Chaque chemin /api/ du code est la valeur d'un champ path (ensuite préfixée par l'origine), jamais une adresse passée telle quelle.
    const apiPaths = [...code.matchAll(/.{6}\/api\//g)].map((match) => match[0]);
    expect(apiPaths.length).toBeGreaterThan(0);
    for (const found of apiPaths) {
      expect(found, `chemin /api/ hors d'un champ path : ${found}`).toMatch(/path:[`'"]\/api\/$/);
    }
    // Chaque appel fetch commence par l'origine de l'API ; seul reste le préchargement de modules de Vite (fetch(x.href)).
    const fetches = [...code.matchAll(/fetch\((.{0,40})/g)].map((match) => match[1] ?? '');
    expect(fetches.length).toBeGreaterThan(0);
    for (const argument of fetches) {
      expect(argument.startsWith(`\`${API}\`+`) || /^\w+\.href,/.test(argument), `fetch sans l'origine de l'API : ${argument}`).toBe(true);
    }
    expect(code).not.toMatch(/XMLHttpRequest|sendBeacon|EventSource/);
  });

  for (const value of ['ftp://127.0.0.1:8000', '', 'http://127.0.0.1:8000/api', 'pas une adresse']) {
    test(`CA191 : vite build échoue avec VITE_API_URL=${JSON.stringify(value)}, en nommant le réglage`, () => {
      let output = '';
      let failed = false;
      try {
        execFileSync('node', [resolve(FRONTEND, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', resolve(FRONTEND, 'test-results/build-invalide')], {
          cwd: FRONTEND,
          encoding: 'utf8',
          env: { ...process.env, VITE_API_URL: value },
          timeout: 60_000,
        });
      } catch (error) {
        failed = true;
        output = String(error instanceof Error ? error.message : error) + String(Reflect.get(Object(error), 'stderr') ?? '') + String(Reflect.get(Object(error), 'stdout') ?? '');
      }
      expect(failed, 'le build aurait dû échouer').toBe(true);
      expect(output).toContain('VITE_API_URL');
    });
  }
});
