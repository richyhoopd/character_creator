/** What is wrong with a hero, for someone who has never seen the data behind it. Each starts with the name it is about. */
const SAID: [RegExp, (name: string) => string][] = [
  [/does not exist|no class talent table/, (n) => (n === 'Inventory' ? 'Something in your gear is no longer in the library. Drop it, or ask who made it.' : `${n} uses something that is no longer in the library.`)],
  [/no ability to cast it with/, (n) => `${n} cannot be cast: nothing says which ability it uses.`],
  [/loop back|go too deep|too many|can have at most/, (n) => `${n} gives too many things at once. Some of them are left out.`],
  [/can be picked|picked too many|more than \d+ picked|not one of the choices|does not say what to choose|do not fit|is not a hit die|no row matches/, (n) => `A choice for ${n} no longer fits. Look under Story and choose again.`],
];

export function inPlainWords(problems: string[]): string[] {
  return [...new Set(problems.map((p) => {
    const name = p.split(': ')[0]!;
    return (SAID.find(([is]) => is.test(p))?.[1] ?? ((n: string) => `Something in ${n} cannot be worked out, so it does not count.`))(name);
  }))];
}
