import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { importedEntries, MAX_BYTES, pictureProblems, PICTURES_DIR, readArtSources, readJson, sharingProblems, sourceProblems, type ArtSource, type Credit } from '../../scripts/pictures/check';
import { waitAfter } from '../../scripts/pictures/art';
import { kindPicture, picturedKinds } from '../../web/src/pictures/pictures';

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
  const first = () => Object.values(map()).find((p) => p.startsWith('icons/'))!;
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

const source = (over: Partial<ArtSource> = {}): ArtSource => ({
  id: 'art/x', entries: ['shadowdark:a'], page: 'https://commons.wikimedia.org/wiki/File:X.jpg', file: 'https://upload.wikimedia.org/x.jpg',
  local: 'x.jpg', title: 'X', artist: 'A. Painter', died: 1918, published: 1905, licence: 'Public domain',
  crop: { x: 0.1, y: 0.1, size: 0.5 }, ...over,
});

describe('sourceProblems', () => {
  const problems = (over: Partial<ArtSource>) => sourceProblems([source(over)]);

  it('accepts public domain or CC0, an artist dead before 1944 and a work published before 1931', () => {
    expect(problems({})).toEqual([]);
    expect(problems({ licence: 'CC0' })).toEqual([]);
    expect(problems({ licence: 'Public Domain Mark', died: 1943, published: 1930 })).toEqual([]);
  });

  it('rejects any other licence, a late death and a late publication', () => {
    expect(problems({ licence: 'CC BY-SA 4.0' })).toHaveLength(1);
    expect(problems({ licence: '' })).toHaveLength(1);
    expect(problems({ died: 1944 })).toHaveLength(1);
    expect(problems({ published: 1931 })).toHaveLength(1);
  });

  it('lets only an explicitly anonymous work, published before 1850, skip the death year', () => {
    expect(problems({ died: null, anonymous: true, published: 1841 })).toEqual([]);
    expect(problems({ died: null, anonymous: true, published: 1850 })).toHaveLength(1);
    expect(problems({ died: null, published: 1841 })).toHaveLength(1);
    expect(problems({ died: null, anonymous: false, published: 1841 })).toHaveLength(1);
  });

  it('judges an uncertain year by its latest year', () => {
    expect(problems({ published: [1600, 1699] })).toEqual([]);
    expect(problems({ published: [1900, 1931] })).toHaveLength(1);
    expect(problems({ published: [1700, 1600] })).toHaveLength(1);
  });

  it('takes the page\'s own wording for the date, never an empty one', () => {
    expect(problems({ published: [1480, 1490], dateText: 'c. 1480–1490' })).toEqual([]);
    expect(problems({ dateText: ' ' })).toHaveLength(1);
  });

  it('wants every field, a page and a file on https, and a crop inside the picture', () => {
    expect(problems({ title: ' ' })).toHaveLength(1);
    expect(problems({ page: 'http://example.org/x' })).toHaveLength(1);
    expect(problems({ crop: { x: 0.6, y: 0, size: 0.5 } })).toHaveLength(1);
    expect(problems({ crop: { x: 0, y: 0, size: 0 } })).toHaveLength(1);
  });

  it('names the picture each problem belongs to', () => {
    expect(problems({ died: 1950 })[0]).toMatch(/^art\/x /);
  });
});

describe('sharingProblems', () => {
  const kinds: Record<string, string> = { c1: 'class', c2: 'class', a1: 'ancestry', d1: 'deity', p1: 'patron', b1: 'background', b2: 'background', b3: 'background', b4: 'background' };
  const run = (...pictures: string[][]) => sharingProblems(pictures.map((entries, i) => source({ id: `art/p${i}`, entries })), (id) => kinds[id]);

  it('lets up to three backgrounds share a picture', () => {
    expect(run(['b1', 'b2', 'b3'], ['c1'])).toEqual([]);
  });

  it('refuses a fourth background', () => {
    expect(run(['b1', 'b2', 'b3', 'b4'])).toHaveLength(1);
  });

  it.each([['class', ['c1', 'c2']], ['class and ancestry', ['c1', 'a1']], ['deity and background', ['d1', 'b1']], ['patron and background', ['p1', 'b1']], ['ancestry and background', ['a1', 'b1']]])(
    'refuses %s sharing',
    (_, entries) => expect(run(entries as string[])).toHaveLength(1),
  );

  it('refuses an entry that has two pictures, and an unknown entry', () => {
    expect(run(['c1'], ['c1'])).toHaveLength(1);
    expect(run(['nobody'])).toHaveLength(1);
  });
});

describe('the illustrations', () => {
  const sources = readArtSources();
  const entries = importedEntries();
  const kindOf = new Map(entries.map((e) => [e.id, e.kind]));

  it('pass the rules on licence and dates', () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sourceProblems(sources)).toEqual([]);
  });

  it('give each class, ancestry, deity and patron its own picture, and a background at most three to share', () => {
    expect(sharingProblems(sources, (id) => kindOf.get(id))).toEqual([]);
    const covered = new Set(sources.flatMap((s) => s.entries));
    const missing = entries.filter((e) => ['class', 'ancestry', 'deity', 'patron', 'background'].includes(e.kind) && !covered.has(e.id));
    expect(missing.map((e) => e.id)).toEqual([]);
  });

  it('are what map.json and credits.json say, in files under the size limit', () => {
    const map = readJson<Record<string, string>>('map');
    const credits = readJson<Record<string, Credit>>('credits');
    for (const s of sources) {
      for (const id of s.entries) expect(map[id]).toBe(s.id);
      expect(credits[s.id]).toMatchObject({ title: s.title, author: s.anonymous ? 'Anonymous' : s.artist, source: s.page });
      expect((credits[s.id].year ?? '').trim()).not.toBe('');
      const file = join(PICTURES_DIR, `${s.id}.webp`);
      expect(existsSync(file)).toBe(true);
      expect(statSync(file).size).toBeLessThan(MAX_BYTES);
    }
    expect(credits['art/lady-justice'].year).toBe('1600–1699');
    expect(readFileSync(join(PICTURES_DIR, 'art/plague-doctor.webp')).subarray(8, 12).toString()).toBe('WEBP');
  });
});

describe('a picture for every kind', () => {
  it('has a working default for each kind the importer makes', () => {
    const kinds = [...new Set(importedEntries().map((e) => e.kind))];
    expect(kinds.length).toBeGreaterThan(10);
    for (const kind of kinds) {
      expect(picturedKinds, kind).toContain(kind);
      expect(existsSync(join(PICTURES_DIR, `${kindPicture(kind)}.svg`)), kind).toBe(true);
    }
  });
});

describe('pictureProblems on illustrations', () => {
  it('reports a file over the size limit and a credit with no year', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pictures-'));
    try {
      cpSync(PICTURES_DIR, dir, { recursive: true });
      const id = Object.values(readJson<Record<string, string>>('map')).find((p) => p.startsWith('art/'))!;
      writeFileSync(join(dir, `${id}.webp`), Buffer.alloc(MAX_BYTES + 1));
      const credits = readJson<Record<string, Credit>>('credits');
      const { year: _year, ...noYear } = credits[id];
      const ids = Object.keys(readJson<Record<string, string>>('map'));
      expect(pictureProblems(ids, readJson('map'), { ...credits, [id]: noYear as Credit }, dir).sort())
        .toEqual([`${id} has no complete credit`, `${id} is over the size limit`].sort());
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('illustration dates', () => {
  it('credits each illustration with its date text, else its year or range', () => {
    const credit = credits();
    for (const s of readArtSources()) {
      const want = s.dateText ?? (Array.isArray(s.published) ? `${s.published[0]}–${s.published[1]}` : String(s.published));
      expect(credit[s.id].year, s.id).toBe(want);
    }
  });
  it('keeps the Master of the Die anonymous', () => {
    const g = readArtSources().find((s) => s.id === 'art/gladiators')!;
    expect(g.died).toBeNull();
    expect(g.anonymous).toBe(true);
  });
});

describe('waitAfter', () => {
  const now = Date.parse('2026-12-19T10:00:00Z');
  it('waits the full seconds the server asks for', () => {
    expect(waitAfter('600', 0, now)).toBe(600_000);
    expect(waitAfter('3600', 3, now)).toBe(3_600_000);
  });
  it('waits until the date the server gives', () => {
    expect(waitAfter('Sat, 19 Dec 2026 10:10:00 GMT', 0, now)).toBe(600_000);
    expect(waitAfter('Sat, 19 Dec 2026 11:00:00 GMT', 0, now)).toBe(3_600_000);
  });
  it('never waits less than the usual pause', () => {
    expect(waitAfter('0', 0, now)).toBe(2500);
    expect(waitAfter('Sat, 19 Dec 2026 09:00:00 GMT', 0, now)).toBe(2500);
  });
  it('grows the pause without a header, capped at two minutes', () => {
    expect(waitAfter(null, 0, now)).toBe(2500);
    expect(waitAfter(null, 2, now)).toBe(10_000);
    expect(waitAfter(null, 10, now)).toBe(120_000);
    expect(waitAfter('soon', 10, now)).toBe(120_000);
  });
});
