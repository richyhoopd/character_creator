import type { ContentEntry } from '../../../shared/protocol';

/** 'Señor’s' and "senor's" are the same to someone typing on a phone. */
const simple = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase().trim();

/** By name: first the ones that start with it, then a word that does, then anywhere. The order inside each stays. */
export function search(entries: ContentEntry[], typed: string): ContentEntry[] {
  const text = simple(typed);
  if (!text) return entries;
  const found: ContentEntry[][] = [[], [], []];
  for (const entry of entries) {
    const name = simple(entry.content.name);
    const at = name.indexOf(text);
    if (at >= 0) found[at === 0 ? 0 : name.includes(` ${text}`) ? 1 : 2]!.push(entry);
  }
  return found.flat();
}
