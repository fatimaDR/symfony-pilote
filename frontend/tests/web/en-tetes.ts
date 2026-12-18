// Contrôle des en-têtes d'une page (CA201, CA202, CA205). Rend la liste des défauts : vide si tout est conforme.
// Utilisé sur les réponses réelles de l'aperçu (securite.spec.ts) et éprouvé sur des réponses truquées (configuration.spec.ts).

export function checkPageHeaders(headers: Record<string, string | undefined>, apiOrigin: string): string[] {
  const problems: string[] = [];
  const lower: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(headers)) {
    lower[name.toLowerCase()] = value;
  }
  const csp = lower['content-security-policy'];
  if (csp === undefined) {
    problems.push('Content-Security-Policy manquant');
  } else {
    const directives = new Map(
      csp.split(';').map((part) => {
        const [name = '', ...values] = part.trim().split(/\s+/);
        return [name, values] as const;
      }),
    );
    const expected: Record<string, string[]> = {
      'default-src': ["'none'"],
      'script-src': ["'self'"],
      'style-src': ["'self'"],
      'connect-src': ["'self'", apiOrigin],
      'img-src': ["'self'"],
      'base-uri': ["'none'"],
      'form-action': ["'none'"],
      'frame-ancestors': ["'none'"],
    };
    for (const [name, values] of Object.entries(expected)) {
      const found = directives.get(name);
      if (found === undefined) {
        problems.push(`directive ${name} manquante`);
      } else if (found.join(' ') !== values.join(' ')) {
        problems.push(`directive ${name} : « ${found.join(' ')} » au lieu de « ${values.join(' ')} »`);
      }
    }
    for (const name of directives.keys()) {
      if (!(name in expected)) {
        problems.push(`directive inattendue ${name}`);
      }
    }
  }
  if (lower['x-content-type-options'] !== 'nosniff') {
    problems.push('X-Content-Type-Options: nosniff manquant');
  }
  if (lower['referrer-policy'] !== 'no-referrer') {
    problems.push('Referrer-Policy: no-referrer manquant');
  }
  if (!(lower['cache-control'] ?? '').includes('no-store')) {
    problems.push('Cache-Control: no-store manquant');
  }
  return problems;
}
