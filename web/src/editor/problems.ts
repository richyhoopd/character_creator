import type { NameOf } from '../library/words';

export type FieldProblem = { path: string; message: string };

/** The server names entries by ID and speaks of types. People get names and something to do. */
export function inWords(message: string, name: NameOf, known: (id: string) => boolean): string {
  const loop = /^"([^"]+)" grants itself/.test(message);
  const named = message.replace(' grants itself', ' gives itself').replace(/"([^"]+)"/g, (all, id: string) => (known(id) ? `“${name(id)}”` : all.replace(/^"|"$/g, (_, i: number) => (i ? '”' : '“'))));
  // A loop ends where it starts; once is enough.
  if (loop) return `${named.replace(/ → [^→]*$/, '')}. Remove this line, or change the other entry first.`;
  if (/^Formula/.test(message)) return named.replace(/^Formula/, 'The formula');
  if (/ does not exist$/.test(message)) return 'This points to something that no longer exists. Remove it, or pick another';
  if (/^(Too small|Too big|Invalid|Unrecognized|Expected)/.test(message)) return 'Something here is missing or out of range. Check each field';
  return named;
}

export const inside = (problems: FieldProblem[], path: string): FieldProblem[] =>
  problems.filter((p) => p.path === path || p.path.startsWith(`${path}.`) || p.path.startsWith(`${path}[`));
