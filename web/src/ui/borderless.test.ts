// The look has no lines: things are told apart by ground, space and pictures. See docs/design/visual-direction.md.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(process.cwd(), 'web/src');
const files = (ending: string) => (readdirSync(SRC, { recursive: true }) as string[])
  .filter((f) => f.endsWith(ending)).sort().map((f) => ({ name: relative(process.cwd(), join(SRC, f)), text: readFileSync(join(SRC, f), 'utf8') }));

/** Without comments, with every line where it was. */
const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));

type Declaration = { line: number; selector: string; prop: string; value: string };

/** Every `prop: value` of a style sheet, with the selectors around it. */
function declarations(css: string): Declaration[] {
  const text = bare(css);
  const found: Declaration[] = [];
  const around: string[] = [];
  let from = 0;
  let depth = 0;
  const close = (to: number) => {
    const part = text.slice(from, to);
    const at = from + part.search(/\S/);
    const [, prop, value] = /^([\w-]+)\s*:\s*([\s\S]+)$/.exec(part.trim()) ?? [];
    if (around.length && prop) found.push({ line: text.slice(0, at).split('\n').length, selector: around.join(' '), prop, value: value! });
    from = to + 1;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (depth) continue;
    else if (c === '{') { around.push(text.slice(from, i).trim()); from = i + 1; }
    else if (c === '}') { close(i); around.pop(); }
    else if (c === ';') close(i);
  }
  return found;
}

/** A shadow without blur draws an edge. */
const sharp = (value: string) => value !== 'none' && value.replace(/\([^()]*\)/g, '').split(',').some((layer) => {
  const [, , blur] = layer.match(/(?<![\w#.-])-?[\d.]+(?:px|rem|em)?(?![\w%])/g) ?? [];
  return !blur || parseFloat(blur) === 0;
});

/** `tokens`: style sheets whose custom properties a shadow may use. */
function linesInCss(css: string, tokens = css): number[] {
  const known = new Map(declarations(tokens).filter((d) => d.prop.startsWith('--')).map((d) => [d.prop, d.value]));
  const resolve = (value: string) => value.replace(/var\((--[\w-]+)\)/g, (whole, name: string) => known.get(name) ?? whole);
  return declarations(css).filter(({ selector, prop, value }) =>
    prop === '--divider' || value.includes('--divider')
    || (prop.startsWith('border') && !prop.endsWith('-radius') && prop !== 'border-collapse' && !(prop === 'border' && /^(0|none)$/.test(value)))
    || (prop.startsWith('outline') && !selector.includes(':focus-visible'))
    || (prop === 'box-shadow' && sharp(resolve(value)))).map((d) => d.line);
}

function linesInTsx(tsx: string): number[] {
  return bare(tsx).split('\n').flatMap((line, i) => {
    const drawn = [...line.matchAll(/\b(border\w*|outline\w*|boxShadow)['"]?\s*:\s*(?:(['"`])(.*?)\2|([^,}]+))/g)].some(([, prop, , quoted, plain]) => {
      const value = (quoted ?? plain ?? '').trim();
      if (prop === 'boxShadow') return sharp(value);
      return !/Radius$|^borderCollapse$/.test(prop!) && !(prop === 'border' && /^(0|none)$/.test(value));
    });
    return drawn || line.includes('--divider') ? [i + 1] : [];
  });
}

const report = (file: { name: string; text: string }, lines: number[]) =>
  lines.map((n) => `${file.name}:${n}  ${file.text.split('\n')[n - 1]!.trim()}`);

describe('No lines around or between things', () => {
  it('has none in the style sheets', () => {
    const sheets = files('.css');
    const all = sheets.map((s) => s.text).join('\n');
    expect(sheets.length).toBeGreaterThan(0);
    expect(sheets.flatMap((s) => report(s, linesInCss(s.text, all)))).toEqual([]);
  });

  it('has none in inline styles', () => {
    const screens = files('.tsx').filter((s) => !s.name.endsWith('.test.tsx'));
    expect(screens.length).toBeGreaterThan(0);
    expect(screens.flatMap((s) => report(s, linesInTsx(s.text)))).toEqual([]);
  });
});

describe('A ground under every control', () => {
  const rules = files('.css').flatMap((s) => declarations(s.text).map((d) => ({ ...d, name: s.name })));
  const grounds = rules.filter((d) => /^background(-color)?$/.test(d.prop));

  it('leaves none without one', () => {
    // A die draws its own ground, in its own shape, behind the number.
    expect(grounds.filter((d) => /\.btn|\.key|\.chip|\.row-link|\.input|\.number|summary/.test(d.selector) && /^(none|transparent)$/.test(d.value))
      .map((d) => `${d.name}:${d.line}  ${d.selector}`)).toEqual([]);
  });

  it('gives Advanced a ground', () => expect(grounds.some((d) => d.selector === '.advanced summary')).toBe(true));

  it('keeps the clear button apart from the search field it sits on', () => {
    const on = (selector: string) => grounds.filter((d) => d.selector.split(/,\s*/).includes(selector)).at(-1)?.value;
    expect(on('.search .btn')).toBeTruthy();
    expect(on('.search .btn')).not.toBe(on('.input'));
  });
});

describe('The check itself', () => {
  it.each([
    'a { border: 1px solid red; }', 'a { border-top: 1px solid red }', 'a { border-color: red; }', 'a { border-style: dashed; }',
    'a { outline: 1px solid red; }', 'a:focus { outline: 1px solid red; }', 'a { --divider: red; }', 'a { background: var(--divider); }',
    'a { box-shadow: 0 0 0 1px red; }', 'a { box-shadow: inset 0 0 0 1px var(--ochre); }', 'a { box-shadow: 0 1px red; }',
    'a { box-shadow: 0 2px 8px rgb(0 0 0 / 0.5), 0 1px 0 #333; }', ':root { --ring: 0 0 0 1px red; } a { box-shadow: var(--ring); }',
    '@media (min-width: 1px) { a { border: 1px solid red; } }',
  ])('finds %s', (css) => expect(linesInCss(css)).toEqual([1]));

  it.each([
    'a { border: 0; }', 'a { border: none }', 'a { border-radius: 4px; border-top-left-radius: 0; border-collapse: collapse; }',
    'a:focus-visible { outline: 3px solid red; outline-offset: 2px; }', '/* border: 1px solid */ a { color: red; }',
    ':root { --up: 0 -8px 40px rgb(0 0 0 / 0.5); } a { box-shadow: var(--up); }', 'a { box-shadow: none; }',
  ])('lets %s be', (css) => expect(linesInCss(css)).toEqual([]));

  it('names the line', () => expect(linesInCss('/* one\ntwo */\na {\n  color: red;\n  border: 1px solid red;\n}')).toEqual([5]));

  it('reads inline styles', () => {
    expect(linesInTsx("<p\n style={{ borderTop: '1px solid red' }} />")).toEqual([2]);
    expect(linesInTsx("<p style={{ boxShadow: '0 0 0 1px red' }} />")).toEqual([1]);
    expect(linesInTsx("<p style={{ border: 0, borderRadius: 4, boxShadow: '0 2px 8px red' }} />")).toEqual([]);
  });
});
