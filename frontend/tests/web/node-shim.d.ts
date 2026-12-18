// @types/node n'est pas installé (aucune installation autorisée pour cette tâche) :
// seules les quelques déclarations utilisées par la configuration et le parcours réel sont écrites ici.

declare const process: {
  env: Record<string, string | undefined>;
  cwd(): string;
};

declare module 'node:child_process' {
  export function execFileSync(
    file: string,
    args: readonly string[],
    options?: { cwd?: string; encoding?: 'utf8'; env?: Record<string, string | undefined>; timeout?: number },
  ): string;
}

declare module 'node:crypto' {
  export function randomBytes(size: number): { toString(encoding: 'hex'): string };
}

declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function readdirSync(path: string): string[];
}

interface ImportMeta {
  /** Dossier du fichier courant (Node 21+). */
  dirname: string;
}

declare module 'node:path' {
  export function resolve(...parts: string[]): string;
}
