import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importedEntries, pictureProblems, PICTURES_DIR, readJson, type Credit } from '../../scripts/pictures/check';

const map = () => readJson<Record<string, string>>('map');
const credits = () => readJson<Record<string, Credit>>('credits');

describe('pictures', () => {
  it('gives every imported entry a picture that exists, is credited and is used', () => {
    const entries = importedEntries();
    expect(entries.length).toBeGreaterThan(1000);
    expect(pictureProblems(entries.map((e) => e.id), map(), credits(), PICTURES_DIR)).toEqual([]);
  });
});

describe('pictureProblems', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pictures-'));
    cpSync(PICTURES_DIR, dir, { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const ids = () => Object.keys(map());
  const first = () => Object.values(map())[0];
  const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}</svg>`;
  const problemsWith = (body: string) => {
    writeFileSync(join(dir, `${first()}.svg`), svg(body));
    return pictureProblems(ids(), map(), credits(), dir);
  };

  it('reports an entry with no picture, and a mapping for an entry that is gone', () => {
    expect(pictureProblems([...ids(), 'shadowdark:new'], map(), credits(), dir)).toEqual(['shadowdark:new has no picture']);
    expect(pictureProblems(ids(), { ...map(), 'shadowdark:gone': first() }, credits(), dir))
      .toEqual(['shadowdark:gone is mapped but is not an entry']);
  });

  it('reports a missing file, an unused file and an unused credit', () => {
    rmSync(join(dir, `${first()}.svg`));
    writeFileSync(join(dir, 'icons/nobody-uses-me.svg'), svg('<path fill="#f2e6d3" d="M1 1h2"/>'));
    const credit = credits()[first()];
    expect(pictureProblems(ids(), map(), { ...credits(), 'icons/not-there': credit }, dir).sort()).toEqual([
      `${first()} has no file`,
      'icons/nobody-uses-me has a file but is not used',
      'icons/nobody-uses-me has no complete credit',
      'icons/not-there has a credit but is not used',
    ].sort());
  });

  it('reports an incomplete credit', () => {
    const broken = { ...credits(), [first()]: { ...credits()[first()], source: 'http://example.org' } };
    expect(pictureProblems(ids(), map(), broken, dir)).toEqual([`${first()} has no complete credit`]);
  });

  it.each([
    ['a script', '<script>alert(1)</script>'],
    ['an event handler', '<path onload="alert(1)" d="M1 1h2"/>'],
    ['an external link', '<image href="https://example.org/x.png"/>'],
    ['a background rectangle', '<path d="M0 0h512v512H0z"/><path d="M1 1h2"/>'],
    ['a background rect', '<rect width="512" height="512"/>'],
  ])('reports an icon with %s', (_, body) => {
    expect(problemsWith(body)).toHaveLength(1);
  });
});
