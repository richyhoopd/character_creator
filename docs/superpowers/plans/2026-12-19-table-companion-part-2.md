# Table Companion, Part 2: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Finish the Table Companion: a borderless and simpler look, a picture for everything, creation anyone understands, sheet, play, and a public link.

**Spec:** `docs/superpowers/specs/2026-12-19-table-companion-design.md`
**Request behind this plan:** `docs/superpowers/prompts/2026-12-19-finish-prompt.md` (wins over the spec on pictures and creation)
**Look:** `docs/design/visual-direction.md` (wins over older briefs and reports on anything visual)
**Earlier plan:** `docs/superpowers/plans/2026-12-19-table-companion.md`; its Tasks 1 to 10 are done. Its interfaces stay fixed. Tasks 8 to 12 here replace its Tasks 11 to 13.

**Architecture:** Nothing changes below the screens except one optional field (`Content.picture`), a kit suggester in `shared/engine/`, and hosting support in `server/`. Pictures are static files in the repo plus two reviewed JSON files. Screens show what the server says is pending and know no specific class.

## Global Constraints

- No borders: no control, card, row, input, chip, tab, panel or picture has a border, outline, divider or ring. Only `:focus-visible` draws one. Things are told apart by ground (`cave`, `stone`, `ledge`), space and pictures.
- Simple first: one question or job per screen, one main action. If a screen needs explaining, remove something.
- Interface text is short plain English. Never "block", "grant", "effect", "scope", "tag" or "modifier" on screen outside Advanced.
- 360 px first; touch targets at least 44 px; text 16 px or more, 14 only for short secondary labels.
- Screens must make sense with `content.text` empty: the hosted copy has no rules prose. Summary sentences are made from structured data (`describe`, Task 4), not cut from `text`.
- The engine never reads `content.kind`, `content.picture` or the name of an entry. Screens contain no class, ancestry or spell names or ids.
- `shared/` imports nothing from `server/`, `web/`, Node or the browser. Randomness is passed in.
- Clients run on plain `http`: no `crypto.randomUUID`, `navigator.clipboard` or wake lock in `web/`.
- Pictures come from this app only. Nothing is loaded from another site while it runs.
- `vendor/`, database dumps, `.env` and imported rules text are never committed, including in fixtures. Images in `vendor/` are never copied.
- Do not use the `impeccable` skill, its scripts, reference files or agents.
- PostgreSQL: container `characters-db`, host port `5434`. Tests use `characters_test` only. The app runs on 3000. End-to-end tests start their own server on 3100 so the owner's running app is left alone. Never touch another container; if a port is taken by something else, report it.
- Custom entries `poluelo` and `vesk` and the accounts in the `characters` database belong to the owner: never change them. Test data goes in `characters_test`.
- Failing test first. Report commands and real output. Never report a test that was not run.
- Commit at the end of each task on branch `table-companion`. Do not push or deploy (Task 14 is the only exception, and the controller runs it).

## Review Focus

1. **Back, reload or lost connection in the middle of creating a hero** → nothing chosen is lost and nothing is applied twice. (Tasks 5 and 6)
2. **Changing the class after choosing spells, talents and a kit** → choices that still apply stay; coins spent on the kit are never counted twice. (Task 6)
3. **A homemade entry whose picture id no longer exists, or an old one with none** → a sensible picture for its kind, never a broken image. (Task 4)
4. **A half-made homemade entry** → kept as a draft and never offered to anyone else. (Task 7)
5. **An unknown field in the source content when publishing** → the hosted copy leaves it out; no rules prose leaks. (Task 12)

## File Map

```
web/src/ui/{tokens,ui}.css  web/src/screens/screens.css   borderless look
web/public/pictures/art/*.webp  web/public/pictures/icons/*.svg
web/src/pictures/map.json         entry id → picture id, reviewed
web/src/pictures/credits.json     picture id → title, author, source, licence
web/src/pictures/pictures.ts      pictureFor, pictureUrl, kindPicture
web/src/ui/Picture.tsx            the one component that draws a picture
web/src/ui/PicturePicker.tsx      choose from our set
web/src/library/describe.ts       one plain sentence from structured data
scripts/pictures/                 icons.ts, art.ts, check.ts, contact-sheet.ts
shared/engine/kit.ts              suggestKit
web/src/screens/{Characters,Hero,Sheet,LevelUp,Lobby,Play,Credits,Invent}.tsx
web/src/screens/create/  web/src/screens/invent/  web/src/screens/play/
playwright.config.ts  tests/e2e/{create,invent,table,solo}.spec.ts
server/import/strip.ts  scripts/export-hosted.ts  Dockerfile  .railwayignore
```

---

### Task 1: Borderless, simpler look on the existing screens

**Files:** Modify `web/src/ui/tokens.css`, `web/src/ui/ui.css`, `web/src/screens/screens.css`, and any `.tsx` in `web/src/ui`, `web/src/screens`, `web/src/library`, `web/src/editor` whose markup only existed to draw lines. Create `web/src/ui/borderless.test.ts`.

- [ ] Failing test `borderless.test.ts`: read every `.css` under `web/src` and fail, naming file and line, on any `border*` (other than `border-radius`, `border: 0`, `border: none`, `border-collapse`), `outline` outside a `:focus-visible` rule, `box-shadow` used as a ring or line (zero blur), or a `--divider` token; read every `.tsx` for the same in inline styles.
- [ ] Remove them. Inputs and quiet buttons become filled `ledge`; rows are separated by space; selected is `ochre` fill with `cave` text, or `ledge` plus an ochre tick; off and on switches differ by fill and knob position; the empty tick box is a `line` fill; the PIN boxes are filled. No control may sit on a ground of its own colour.
- [ ] Simplify while there: remove repeated labels, helper text that repeats the heading, and grounds inside grounds.
- [ ] Look at sign-in, library list, a content card, the editor, sheets, pickers and number pads in the running app at 360x740 and 1280x800. Text contrast stays AA. Keyboard focus is still visible.
- [ ] `npm run typecheck && npm test && npm run build`. Commit `style: borderless, simpler screens`.

### Task 2: Picture machinery and an icon for every thing

**Files:** Create `web/public/pictures/icons/`, `web/src/pictures/{map,credits}.json`, `web/src/pictures/pictures.ts`, `scripts/pictures/{icons,check,contact-sheet}.ts`, `server/test/pictures.test.ts` (or beside the file) + tests. Modify `shared/content.ts` (optional `picture`), `package.json` (`pictures:icons`, `pictures:check`, `pictures:sheets`).

**Interfaces — Produces:**
```ts
// picture id: 'icons/<name>' or 'art/<name>', [a-z0-9-]+ after the slash
type Credit = { title: string; author: string; source: string; licence: string }   // source: exact https page or file URL
map.json:     Record<entryId, pictureId>
credits.json: Record<pictureId, Credit>
pictureFor(c: { id: string; kind: string; picture?: string }): string     // own picture, else map, else the picture for its kind
pictureUrl(id: string): string                                            // '/pictures/icons/x.svg' | '/pictures/art/x.webp'
kindPicture(kind: string): string
Content.picture?: string                                                  // validated by shape only; the engine never reads it
```

- [ ] Failing tests: `pictureFor` order and fallbacks (unknown id falls back to the kind); `contentSchema` accepts a well-shaped `picture` and refuses a URL or a path with `..`; **coverage test**: every imported entry (ids from the pinned sources through the importer) has a map entry, every mapped file exists, every file has a complete credit, no credit or file is unused, no SVG contains script, external links or a background rectangle.
- [ ] Fetch the icon repository at commit `82d948812bfe3f269ef8f731dcdb07b08160edc4` into a git-ignored folder. `scripts/pictures/icons.ts` copies only the icons in use, removes the black square behind them, sets one fill from the palette, and writes author and licence per icon from the repository's own licence file.
- [ ] Map all spells, weapons, armour, gear, talents, class abilities, conditions, effects, languages, properties and tables. A thing shows itself; a power shows what it does. Different weapons get different icons where the set has them. `img` paths in `vendor/` are hints. Until Task 3, classes, ancestries, backgrounds, deities and patrons map to an icon too.
- [ ] `pictures:sheets` renders contact sheets (PNG, about 60 entries each, picture at 48 and 96 px with name and kind under it) into `.superpowers/pictures/`. Look at every sheet and replace misfits. The controller looks at all of them again before the task closes.
- [ ] Tests, commit `feat: an icon for every entry`.

### Task 3: Illustrations

**Files:** Create `web/public/pictures/art/`, `scripts/pictures/art.ts`, `scripts/pictures/art-sources.json`. Modify `map.json`, `credits.json`, `package.json` (`pictures:art`, dev dependency `sharp`).

- [ ] Classes (22), ancestries (19), deities (22) and patrons (6): one illustration each, not shared. Backgrounds (100): at most three related ones share one.
- [ ] `art-sources.json` per picture: work page URL, file URL, title, artist, year of death, year published, licence as stated on that page, crop (x, y, size as fractions). Accept only: the page itself says public domain or CC0, artist died before 1944, published before 1931. The check script enforces dates and licence fields.
- [ ] No nudity or sexualised figures, no photographs, no AI-made pictures. Look at each downloaded picture before accepting it.
- [ ] One treatment by `art.ts`: square crop on the face or main subject, 512 px WebP under 60 KB, tone mapped from `cave` through earth colours to `bone`. Readable at 48 px.
- [ ] Requests one at a time with pauses, obey `Retry-After`, generic client name, no owner name or email. Originals stay in a git-ignored folder.
- [ ] Coverage test extended: those five kinds map to `art/`, sharing limits hold. Contact sheets as in Task 2, looked at by the implementer and the controller.
- [ ] Commit `feat: illustrations for people, gods and callings`.

### Task 4: Pictures on every screen, Credits, and choosing a picture

**Files:** Create `web/src/ui/{Picture,PicturePicker}.tsx`, `web/src/library/describe.ts`, `web/src/screens/Credits.tsx` + tests. Modify `web/src/ui/{Row,ContentPicker,LongList}.tsx`, `web/src/screens/{Library,ContentEditor}.tsx`, `web/src/App.tsx`, `web/src/route.ts`, css.

**Interfaces — Produces:**
```ts
<Picture of={content | { id, kind, picture }} size={48 | 64 | 96 | 'card' | 'hero'} />     // alt="", loading="lazy", fixed size before load
<PicturePicker value={pictureId} onPick={(id) => void} />                                   // our set, grouped, searchable by plain words
describe(c: Content, lookup): string        // "Hits for d8 in one hand or d10 in two." Never uses c.text. Never empty.
```

- [ ] Failing tests: rows, cards and pickers show the mapped picture with `alt=""` and width and height set; a broken or unknown id shows the kind's picture; `describe` gives a non-empty sentence, with no raw key, id or formula token in it, for **every** imported entry with `text` blanked; picking a picture on a homemade entry is saved and shown; copying an imported entry starts with its picture; Credits lists every picture in use with author, link and licence.
- [ ] Library rows and cards show pictures. Credits is reachable from the library and from sign-in.
- [ ] Check at both widths. Commit `feat: pictures everywhere and credits`.

### Task 5: Make one for me, and a hero you can change

**Files:** Create `web/src/screens/{Characters,Hero}.tsx`, `web/src/screens/create/{HeroBar,draft}.ts(x)`, `shared/engine/kit.ts`, `playwright.config.ts`, `tests/e2e/{create.spec,helpers,server}.ts` + tests. Modify `shared/protocol.ts`, `server/routes/characters.ts`, `server/characters.ts`, `web/src/App.tsx`, `web/src/route.ts`, `package.json` (`test:e2e`).

**Interfaces — Produces:**
```ts
suggestKit(c: CharacterData, lookup: Lookup, coinsCp: number): { items: { contentId: string; quantity: number }[]; costCp: number }
   // only item data and the hero's own proficiencies, slots and hands; never over the coins or slots; carries a light when it can
POST /api/characters/random  { fixed?: Partial<CharacterData> } → CharacterAnswer        // complete, with name, kit worn and paid for
<HeroBar hero onPart />      // picture, name, HP, AC, six abilities; always visible while creating
```

- [ ] Failing tests: `suggestKit` for every class of both sources is affordable, fits the slots, uses only what the class may use, and is never empty when the hero has coins; the random route returns a hero with nothing pending, a name, a weapon the hero can use and coins that add up (started − kit = left); Characters empty state offers both ways in; the list shows picture, name, ancestry, class and level; Hero shows every part and each is a button.
- [ ] Characters list, the two big choices, **Make one for me** to a finished hero that already shows what is needed to play (HP, AC, abilities, attacks, spells, gear). "Another one" makes a different hero in place of this one without leaving discarded heroes behind.
- [ ] A hero's picture is their ancestry's by default; the class picture sits beside it.
- [ ] `playwright.config.ts`: 360x740, one worker, its own server on 3100 with `characters_test`, through the LAN address. `create.spec.ts`: list to finished sheet in **at most 4 taps**, counted by the test. If the cached Chromium does not match, install the matching one with `npx playwright install chromium`.
- [ ] Commit `feat: make one for me`.

### Task 6: I'll choose

**Files:** Create `web/src/screens/create/{Create,Steps,Abilities,Pick,Pending,Gear,Name}.tsx` + tests. Modify `Hero.tsx`, `draft.ts`, `create.spec.ts`.

- [ ] Failing component tests, with data from the server's answers:
  - Order is abilities, ancestry, class, background, gear, name. One question per screen. Steps are named; a finished one can be tapped.
  - Tapping a card opens it in place with picture, what it gives, and one button ("Be an Elf") that saves and moves on when nothing is left to answer.
  - Everything a choice brings is asked on that screen under it, drawn from `pending` only: an Elf asks 1 of 2 talents; a Wizard asks 3 tier-1 spells and languages; a Warlock asks for a patron; a distribute choice allows two points on one ability or two.
  - Changing class drops only choices that no longer apply. Back and reload lose nothing. A retry applies nothing twice.
  - After a CON talent at level 1 the same hit-point dice are sent again; the screen asks for one more die if the new choice needs it.
  - Gear: a kit is selected and paid for; *Change gear* opens in place with coins and slots always visible; a shield with a two-handed weapon asks what to take off; the player can enter their own gold roll.
  - *Make your own* ends each list, opens over the step, and returns with the new thing selected. *Surprise me* works on every step.
  - From the finished hero, tapping a part opens only that part, and choosing returns to the same place.
- [ ] Where the rules fix an order or amount, the rules win and one short sentence says so.
- [ ] e2e: a Human Fighter in **at most 20 taps**; an Elf Wizard complete; reload halfway.
- [ ] Commit `feat: create a hero step by step`.

### Task 7: Invent something

**Files:** Create `web/src/screens/Invent.tsx`, `web/src/screens/invent/{KindStep,StartStep,Card,PartEditor,PowerSentence,Advanced,TryOnHero}.tsx`, `web/src/editor/ready.ts` + tests. Replace the screens of `ContentEditor.tsx`; keep `web/src/editor/{draft,blocks,values,problems}` logic and the "Nothing that is stored gets lost" tests. Modify `server/routes/content.ts`, `server/content.ts`, `shared/{content,protocol}.ts`, migration if needed.

**Interfaces — Produces:**
```ts
missing(c: Content, lookup): { path: string; message: string; fix?: { label: string; apply(c: Content): Content } }[]   // "A class needs a hit die." fix "Use d6"
Content entry answer gains draft: boolean     // drafts are listed only for their owner and never offered in pickers or by `query`
```

- [ ] Failing tests: kind cards, then *start from something similar* with search, *Start empty* last; one screen with the card as players will see it; tapping a part opens its editor over the card and closes back; never more than one layer; a weapon asks only name, picture, damage die, hands, reach, anything special; no banned word outside Advanced (scan rendered text for every kind); "Anything special?" adds an existing power in one tap; a new power is a sentence with choices and an item's bonus applies to that item only; finishing something that does nothing is refused with a message and a one-tap fix; a draft is kept, is invisible to another account in lists, pickers, random heroes and by id, and survives a reload; after saving, *Try it on a hero* shows the numbers before and after; the round-trip tests for stored values still pass.
- [ ] Settle the minors from the Task 10 reviews that fall in these screens.
- [ ] e2e `invent.spec.ts`: a weapon from an existing one in **at most 8 taps**, typing aside.
- [ ] Commit `feat: invent things from the card`.

### Task 8: Sheet and level up

**Files:** Create `web/src/screens/{Sheet,LevelUp}.tsx`, `web/src/screens/sheet/` + tests. Modify `Hero.tsx` (one hero view: no second sheet that shows the same things).

- [ ] Failing tests: tabs Actions, Gear, Spells, Story; any number opens its parts in place; equipping asks what to take off; adding a homemade or magic modification to an item changes the attack shown; using up, stashing, breaking and dropping items; coins and XP by signed amounts; slots as boxes; level up shows the die, accepts its value, then asks pending choices on the same screen, and a retry never spends two levels (409 reloads); level 0 to 1 asks for the class and offers "Roll starting gold"; problems on a hero are shown in plain words; deleting a hero asks first.
- [ ] e2e: give an invented sword to a hero and see the attack change; level up.
- [ ] Commit `feat: sheet and level up`.

### Task 9: Newcomer test

**Run by the controller; fixes by the implementer.** A fresh agent with only the running app gets three goals: make a hero you like; make an Elf Wizard; invent a magic sword and give it to your hero. It logs every hesitation, step back and guess. Fix and repeat with another fresh agent, up to three rounds.

- [ ] Findings and fixes in the ledger; what is left goes in the final report.
- [ ] Screenshots of every step at 360x740 and the local link for the owner. Do not wait for an answer.
- [ ] Commit `fix: what newcomers stumbled on`.

### Task 10: Lobby and play

**Files:** Create `web/src/screens/{Lobby,Play}.tsx`, `web/src/screens/play/` + tests. Modify `web/src/App.tsx`, `web/src/socket.ts` as needed.

Requirements: Task 12 of the earlier plan, spec sections on sessions and the play screen.

- [ ] Failing component tests: each `Step` type renders by its `type` only; `say` notices stay until dismissed; while disconnected a banner shows and actions are disabled; rejoining restores the pending step; a participant without `me` (the host with no seat) has a view; the session `code` is sent in every session message; Normal, Advantage and Disadvantage, and situations, change the dice asked for; dying replaces the screen; the ended view shows the summary.
- [ ] On my turn the screen shows what I can do, which dice to roll and what happened, without leaving it. Attacks, spells, effects and people all show pictures. One roll owns the screen while it lasts.
- [ ] Check all states at both widths. Commit `feat: lobby and play`.

### Task 11: Whole-table tests and README

**Files:** Create `tests/e2e/{table,solo}.spec.ts`. Modify `README.md`.

- [ ] `table.spec.ts`: two phones and Bram at the table. A casts Warding Word on B, B's AC changes without a reload. A casts it on Bram, A sees the sentence. B closes the browser, A casts Holy Weapon on B, B returns and has it. End session: XP and gold kept on both sheets, HP reset.
- [ ] `solo.spec.ts`: one phone, three people; attack, spell, death, end.
- [ ] README: from a fresh clone to a phone at the table, `npm run play`, the address to open, the macOS firewall prompt, tests, where pictures come from.
- [ ] `npm run typecheck && npm test && npm run build && npx playwright test`. Commit `test: a whole session at the table`.

### Task 12: Ready for hosting

**Files:** Create `server/import/strip.ts`, `scripts/export-hosted.ts`, `Dockerfile`, `.railwayignore` + tests. Modify `server/{config,app,main,auth,attempts}.ts`, `README.md`.

Requirements: `.superpowers/sdd/2026-12-19-table-companion/task-13-brief.md` (12 points), plus pictures and credits in the hosted copy.

- [ ] Failing tests: the allow-list stripper against real source prose and an unknown field; no homebrew in the export; idempotent load on start; every class × every ancestry from both sources on the stripped content; every screen sentence exists with empty text; health route; secure cookie behind the https proxy; attempt limits with the real address behind the proxy; expired sign-ins removed; the exact list of files an upload would contain (no `vendor/`, dump, `.env`, or unstripped text).
- [ ] Trial run against a new database `characters_hosted_check` on port 5434; drop only that one afterwards.
- [ ] Commit `feat: hosting`.

### Task 13: Whole-branch review

- [ ] Final review on the most capable model; settle every deferred finding in both ledgers and both Task 10 reviews; one fix wave; a full session played in two browser windows by the controller.
- [ ] `npm run typecheck && npm test && npm run build && npx playwright test`, output kept.

### Task 14: Deploy and report

**Run by the controller.** New Railway project `table-companion` with its own Postgres in workspace `8ef4d4c8-69e5-4c48-a1ef-8724980984d3`, local `railway` CLI with explicit ids. Stop if it needs a sign-in, a payment or an upgrade.

- [ ] Prove on the live site: two browsers in one session, pictures and credits load, no imported rules text in any answer.
- [ ] Final report in Spanish; session note in `~/Work/_vault` by its conventions.
