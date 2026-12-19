# Table Companion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A phone-first web app to create Shadowdark characters from freely combinable content and play a session with guided rolls and effects that reach other players' characters.

**Architecture:** A pure TypeScript rules engine (`shared/`) is used by a Fastify + Socket.IO server that owns all state in PostgreSQL. React clients send intentions and render what the server returns. Content is data made of blocks; the engine reads blocks and never branches on a content's kind.

**Tech Stack:** TypeScript, React 19, Vite, Fastify, Socket.IO, Drizzle ORM + `pg`, Zod, Vitest, Testing Library, Playwright, PostgreSQL 17 in Docker.

**Spec:** `docs/superpowers/specs/2026-12-19-table-companion-design.md`

## Global Constraints

- One npm package, `"type": "module"`, TypeScript `strict`. No `react-scripts`.
- Versions seen on npm on 2026-12-19, not yet tested together: vite 8.4.4, @vitejs/plugin-react 6.3.1, vitest 5.1.2, typescript 7.1.2, fastify 5.12.10, socket.io and socket.io-client 4.8.4, drizzle-orm 0.45.4, drizzle-kit 0.31.11, zod 4.6.7, pg 8.23.1, @playwright/test 1.66.1, tsx 4.23.16. If two conflict, take the newest compatible version and record it in the task report.
- PostgreSQL: container `characters-db`, host port `5434`, databases `characters` and `characters_test`. Never touch another container.
- Server port `3000`, bound to `0.0.0.0`.
- `shared/` imports nothing from `server/`, `web/`, Node or the browser. Randomness is passed in as an argument.
- The engine never reads `content.kind`.
- Content sources are pinned: `foundryvtt-shadowdark` `758608a7caf2aab0f8f4811ac029d4e8ad2d886e`, `foundryvtt-unnatural-selection` `f31b703fc2bcd9a612439fdfdc30b077b28d8507`. `vendor/` is git-ignored; imported rules text is never committed.
- Clients run on plain `http`: no `crypto.randomUUID`, `navigator.clipboard` or wake lock in `web/`.
- Interface text in English. Phone first at 360 px; touch targets at least 44 px.
- Commit at the end of each task, on branch `table-companion`. Do not push.

## Review Focus

1. **Double tap or retry on a slow phone** → the action applies once. (Task 8)
2. **Target's phone drops while the spell is being cast** → target's character still changes, caster also gets the sentence, target sees it on return. (Task 8)
3. **Two people change the same character at once** → both changes count; no lost HP update. (Task 8)
4. **Custom content with a circular grant, a missing reference or a bad formula** → a clear message when saving; never a hung or blank sheet. (Tasks 2 and 10)
5. **A phone on the LAN address** → sign-in and play work without secure-context browser features. (Task 12)

## File Map

```
docker-compose.yml  vite.config.ts  vitest.config.ts  tsconfig.json  drizzle.config.ts  playwright.config.ts
scripts/fetch-content.sh   scripts/import-content.ts
shared/content.ts          Content schema (Zod) and types
shared/engine/formula.ts   dice and formula parsing
shared/engine/effects.ts   effect evaluation
shared/engine/build.ts     grants → resolved character
shared/engine/derive.ts    AC, slots, HP, hands, spells known
shared/engine/actions/     attack.ts spell.ts ability.ts check.ts luck.ts index.ts
shared/engine/announce.ts  sentences
shared/engine/level.ts     creation and level-up
shared/protocol.ts         API and socket message types
server/db/                 schema.ts migrations/ client.ts
server/import/             foundry.ts (mapping) run.ts
server/routes/             auth.ts content.ts characters.ts
server/session/            store.ts service.ts socket.ts
server/app.ts server/main.ts
web/index.html web/src/    main.tsx api.ts socket.ts ui/ screens/
tests/e2e/
```

Unit tests sit next to their file as `*.test.ts(x)`.

---

### Task 1: Project base and database

**Files:** Create `docker-compose.yml`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `drizzle.config.ts`, `server/app.ts`, `server/main.ts`, `server/db/{schema,client}.ts`, `web/index.html`, `web/src/main.tsx`, `.env.example`. Modify `package.json`, `.gitignore`, `README.md`. Delete the CRA template in `src/` and `public/`. Test: `server/app.test.ts`.

**Interfaces — Produces:**
- `buildApp(deps: { db: Db }): Promise<FastifyInstance>`; `createDb(url: string): Db`
- Scripts: `db:up` (compose up, wait until healthy), `db:migrate`, `dev` (server + Vite with `/api` and `/socket.io` proxied), `build`, `play` (build, migrate, serve web and API on port 3000, print each LAN URL), `test`, `typecheck`, `content:fetch`, `content:import`
- Env: `DATABASE_URL=postgres://characters:characters@localhost:5434/characters`, and `TEST_DATABASE_URL` for `characters_test`
- Tables (Drizzle), drawn in `docs/superpowers/specs/2026-12-19-data-model.html`. `id` is a `uuid` made by Postgres unless stated:

| Table | Columns |
|---|---|
| `accounts` | id, name (unique, case-insensitive), pin_hash |
| `auth_tokens` | token_hash, account_id, created_at |
| `content` | id text PK, kind, name, source, tags text[], data jsonb, owner_id null, archived |
| `characters` | id, account_id, name, level, xp, gp, sp, cp, abilities jsonb, sources text[], choices jsonb, extra_spells text[], alignment, hp_gains jsonb |
| `inventory` | id, character_id, content_id, mods text[], quantity, grip null `worn\|one\|two`, broken, stashed |
| `sessions` | id, code, host_account_id, status `lobby\|active\|ended`, started_at, ended_at |
| `participants` | id, session_id, name, account_id null, character_id null, live, state jsonb |
| `active_effects` | id, session_id, target_id null, target_name, caster_id, source_content_id, effects jsonb, rounds_left null, expires_at null, focus |
| `pending_actions` | id, participant_id, state jsonb |
| `session_log` | id, session_id, action_id, step_id, entry jsonb, response jsonb, at; unique (session_id, action_id, step_id) |

`characters.sources` is `string[]` of content IDs (class, ancestry, background, anything else). `characters.sources`, `characters.extra_spells` and `inventory.mods` have no foreign key (arrays): the server checks the IDs on write, and content is archived, never deleted. `hp_gains` holds the HP gained at each level; level 1 already includes CON, so later CON changes do not alter it. Coins are stored as pieces because slots count pieces. A partial unique index on `participants(character_id) where live` allows one live participation per character; `endSession` clears `live` in the same transaction. `active_effects.target_id` is null when the target is not a participant (a monster, a door); `target_name` is always filled.

- [ ] Write the failing test: `GET /api/health` returns 200 `{ ok: true, db: true }` against `characters_test`.
- [ ] Run `npm test -- server/app.test.ts`; expect failure, `buildApp` missing.
- [ ] Implement. The compose file has a health check and a named volume, and creates both databases. Test setup migrates `characters_test` and truncates between files; server test files run one at a time.
- [ ] Run `npm run db:up && npm run db:migrate && npm test && npm run typecheck && npm run build`; all pass.
- [ ] README: exact commands from clone to playing.
- [ ] Commit `chore: replace CRA template with Vite, Fastify and Postgres`.

### Task 2: Content model, formulas and effects

**Files:** Create `shared/content.ts`, `shared/engine/formula.ts`, `shared/engine/effects.ts` + tests.

**Interfaces — Produces:**

```ts
type Ability = 'str'|'dex'|'con'|'int'|'wis'|'cha'
type Effect = { key: string; op: 'add'|'multiply'|'override'|'downgrade'; value: number|string|boolean; scope?: 'self'|'this'; when?: string
  chooseFor?: 'weapon'|'armor'|'ability'|'spell' }                      // `when`: text of the situation, e.g. "vs giants"
type AppliedEffect = Effect & { label: string; sourceId: string; itemId?: string; situationId?: string }
type Query = { kind?: string; tags?: string[]; tier?: number; list?: string }
type Grant = ({ ref: string } | { choose: number; from: string[]|Query } | { rollOn: string }   // a table ID, or 'class-talents' = the talent table of the character's class
  | { distribute: number; max: number } | { oneOf: Grant[] }) & { atLevel?: number }
type Duration = { type: 'instant'|'rounds'|'turns'|'minutes'|'hours'|'days'|'focus'|'permanent'|'unlimited'|'unstated'; value?: number|string }
type Dice = { count: number; sides: number; keep?: 'high'|'low' }
type Part = { label: string; op: string; value: number|string }
type Content = { id: string; kind: string; name: string; source: string; text: string; tags: string[]
  effects?: Effect[]; grants?: Grant[]; proficiency?: Proficiency; hitDie?: string; spellcasting?: Spellcasting
  languages?: Languages; titles?: Title[]; item?: ItemBlock; spell?: SpellBlock; action?: ActionBlock; table?: TableBlock }
type Proficiency = { armor: string[]|'all'; weapons: string[]|'all'; shields: boolean }        // IDs or tags
type Spellcasting = { ability: Ability; list: string; known: Record<number, Record<number, number>> }   // level → tier → count
type Languages = { fixed: string[]; common: number; rare: number; choose?: { count: number; from: string[] } }
type Title = { from: number; to: number; lawful: string; neutral: string; chaotic: string }
type ItemBlock = { costCp: number; slots: { used: number; perSlot: number; freeCarry: number }; properties: string[]; magic?: boolean
  weapon?: { melee: boolean; ranged: boolean; range: 'close'|'near'|'far'; oneHanded?: string; twoHanded?: string; base?: string; ammo?: string }
  armor?: { base: number|null; ability?: Ability; modifier: number; shield: boolean; baseArmor?: string }
  ammoClass?: string; light?: { minutes: number; near: number }; charges?: number; casts?: string; useKind?: 'scroll'|'wand'|'potion' }
type ActionBlock = { ability?: Ability; dc?: number; uses?: number; loseOnFailure: boolean; formula?: string }
type TableBlock = { formula: string; rows: { from: number; to: number; text: string; grants?: Grant[] }[] }
type RollData = Record<string, number|string>                           // flat: 'level.value', 'bonus.backstabdice', 'abilities.str.mod'
const contentSchema: z.ZodType<Content>
validateContent(c: unknown, lookup: (id: string) => Content|undefined): { ok: true; content: Content } | { ok: false; errors: { path: string; message: string }[] }
parseDice(f: string): { dice: Dice[]; bonus: number }       // '(1+1)d6+d4+2' → 2d6, 1d4, +2
evalFormula(f: string|number, data: RollData): string        // '1+floor(@level.value/2)' → '2'; dice terms stay
evaluate(key: string, base: number, effects: AppliedEffect[], ctx: { selectors?: string[]; enabled?: string[]; data: RollData }): { value: number; dice: Dice[]; parts: Part[] }
collect(key: string, effects: AppliedEffect[]): (string|boolean)[]      // keys that hold lists or switches, e.g. languages, allowAllItems
```

`SpellBlock = { tier; lists: string[]; range; duration: Duration; target: 'self'|'one'|'many'; formula?; outcome: 'damage'|'healing'|'none'; applies?: Effect[]; criticalApplies?: Effect[] }`. `ItemBlock` covers the fields in spec §5, with `properties: string[]`. Keys drop Foundry's `system.` prefix. `{choice}` in a key stands for a player's choice; such an effect carries `chooseFor`. `item.casts` is the ID of the spell in a scroll or wand; neither source ships ready-made ones, so players make them in the library. All types above are exported from `shared/content.ts`.

- [ ] Failing tests, with these assertions:
  - `evaluate('attributes.ac.value', 12, [add 2])` → 14; `[add 2, override 14]` → 14; `[override 14, override 18]` → 18; add 1 then multiply 2 on base 3 → 8.
  - `[downgrade 3]` on 15 → 3, on 2 → 2.
  - `roll.melee.bonus` also collects `roll.attack.bonus.all`; selector `this` applies only to the effect's own item; `when` applies only if listed in `enabled`.
  - `evalFormula('1+@bonus.backstabdice+floor(@level.value/2)', level 3, backstabdice 0)` → `'2'`.
  - An add of `d6` to a damage key → `value` unchanged, `dice` gains 1d6. An add of `d@bonus.destineddie` with 6 → 1d6.
  - `parseDice(evalFormula('(1 + (floor(@level.value/2)))d6', level 3))` → 2d6; `parseDice('d8')` and `'1d8'` are equal.
  - `collect` returns `true` for `allowAllItems`, and every language ID added by two effects.
  - `evalFormula` rejects anything outside numbers, `+ - * / ( )`, dice, `@paths`, `floor ceil min max`. It is a parser; no `eval` or `Function`.
  - `validateContent` reports: missing ref, bad formula, and a cycle A→B→A as `grants: "A" grants itself through "B"`.
  - A content of kind `ancestry` with a `spellcasting` block is valid.
- [ ] Run; fail. Implement. Run; pass.
- [ ] Commit `feat: content blocks, formulas and effect evaluation`.

### Task 3: Foundry importer

**Files:** Create `scripts/fetch-content.sh`, `scripts/import-content.ts`, `server/import/{foundry,run}.ts` + tests.

**Interfaces:**
- Consumes: `contentSchema`, `validateContent`, `Db`.
- Produces: `mapDocuments(source: 'shadowdark'|'unnatural-selection', docs: FoundryDoc[]): { contents: Content[]; warnings: Warning[] }`; `runImport(db, vendorDir): Promise<ImportReport>`. IDs are `<source>:<foundryId>`.

Source facts:
- Files are `data/packs/<pack>.db/*.json`. `_key` gives the role: `!items!id`, `!items.effects!parent.id`, `!tables!id`, `!tables.results!table.id`, `!folders!id` (skip). Skip pregens, monsters, macros, documentation, documents, quickstart and journal packs.
- Core effects hold `system.changes[].type`; Unnatural Selection holds `changes[].mode` with 2 = add, 5 = override.
- Spells refer to effects in their description: `@UUID[Compendium.shadowdark.spell-effects.…<id>]`; dice appear as `[[/r 1d6]]`. Resolve both; clean the HTML to plain text with paragraphs.
- Table result types: `text`, `document`, `pack`, and legacy `0` = text, `2` = document. "Choose 1" groups become a `choose` grant.
- `REPLACEME` → `{choice}`. Unnatural Selection `bonuses.*` keys: `acBonus` (4 uses) → `attributes.ac.value`; `advantage` `REPLACEME` → `{choice}` on the matching `roll.*.advantage`; `spellcastingCheckBonus` → `roll.spell.bonus`; `unarmoredAcBonus` → `attributes.ac.unarmored`; `acBonusFromAttribute` → `attributes.ac.value` with the ability modifier; `weaponDamage*ByProperty` → `roll.attack.upgrade-damage-die.<property>` or `roll.attack.extra-damage-die.<property>`. There are 11 uses of 8 keys, all mode 2. Read each before mapping it. One that does not fit becomes text plus a warning, never a guess.
- An effect with `flags.shadowdark.situational` is situational: its name becomes `when`.
- Hit dice appear as `d8` and `1d8`, and empty for "Level 0". Normalise to `d8`.
- Duration `realTime` `'1h'` → 1 hour. Deadlight has `'1'` with no unit → `unstated` plus a warning. An empty duration type (12 Unnatural Selection spells) → `unstated` plus a warning: the effect lasts until somebody ends it.
- Human's "Ambitious" has only text; the release matches it by name. The importer adds the grant `{ rollOn: 'class-talents', atLevel: 1 }` from an overrides map keyed by ID. This map is the only place where a specific entry may be named.
- The "Distribute to Stats" table (1d1, +1 to every ability, text "+2 points to distribute") → `{ distribute: 2, max: 2 }`, not its effects.
- Warlock has `patron.required` and `startingBoons: 1` → a `choose` grant over the 6 patrons and a roll on the chosen patron's `boonTable` at level 1. At later talent levels → `oneOf` the boon table or the class talent table.
- "Level 0" is imported as a class with no hit die and no talent table, tagged `level-0`.

- [ ] `fetch-content.sh`: clone both repos into `vendor/`, check out the pinned commits, exit non-zero if `git rev-parse HEAD` differs.
- [ ] Failing tests on the real `vendor/` files. If absent, fail with `Run npm run content:fetch first`.
  - Counts, core: 16 classes, 7 ancestries, 60 backgrounds, 156 spells, 130 talents, 22 class abilities, 18 properties, 14 languages, 12 deities, 6 patrons, 43 conditions, 83 spell effects, 69 gear, 113 magic items, 67 tables (816 in all).
  - Counts, Unnatural Selection: 6, 12, 40, 49, 61, 8, 6, 18, 10 in the same order up to deities; 15 effects, 19 spell effects, 13 gear, 23 tables (280 in all).
  - Wizard: `hitDie` `d4`, level 3 knows `{1:4, 2:1}`, ability `int`. Longsword: 900 cp, `d8`, range close. Chainmail: 13 + DEX, 2 slots. Arrows: 20 per slot.
  - Ambitious has the `class-talents` grant; Warlock has the patron grants; "Distribute to Stats" has `distribute`. Stout gives hit-die advantage.
  - Every spell with an `unstated` duration is in `warnings`.
  - Holy Weapon: range `close`, 5 rounds, applies `roll.attack.bonus.all` +1 and `roll.attack.damage.all` +1. Mage Armor: override 14, critical 18.
  - Fighter talents: 2d6; a roll of 4 gives +1 melee and ranged attacks; 7–9 offers one of three; every total from 2 to 12 has a result.
  - Every imported content passes `validateContent`; anything that cannot be mapped is listed in `warnings`.
  - Running the import twice gives the same row count and leaves custom content untouched.
- [ ] Run; fail. Implement. Run; pass. Put the full warnings list in the task report.
- [ ] Commit `feat: import Shadowdark 4.1.3 and Unnatural Selection content`.

### Task 4: Build and derive a character

**Files:** Create `shared/engine/build.ts`, `shared/engine/derive.ts` + tests.

**Interfaces — Produces:**

```ts
type CharacterData = { name: string; level: number; xp: number; gp: number; sp: number; cp: number; abilities: Record<Ability, number>
  alignment: string; sources: string[]; choices: Record<string, string[]>; extraSpells: string[]; hpGains: number[]; inventory: OwnedItem[] }
type OwnedItem = { id: string; contentId: string; mods: string[]; quantity: number; grip: null|'worn'|'one'|'two'; broken: boolean; stashed: boolean }
type Lookup = { get(id: string): Content|undefined; query(q: Query): Content[] }
resolveCharacter(c: CharacterData, lookup: Lookup): { contents: Content[]; pending: PendingChoice[]; effects: AppliedEffect[]; problems: string[] }
type PendingChoice = { path: string; kind: 'choose'|'roll'|'distribute'|'hp'; count: number; options: string[]; table?: string; dice?: Dice[]; max?: number }
deriveSheet(c: CharacterData, lookup: Lookup, active?: AppliedEffect[]): Sheet
type Num = { value: number; parts: Part[] }
type Sheet = { abilities: Record<Ability, Num & { mod: number }>; ac: Num; hpMax: Num; slots: { used: number; max: number }; handsFree: number
  attacks: { itemId: string; name: string; kind: 'melee'|'ranged'; hands: 1|2; bonus: Num; damage: { dice: Dice[]; bonus: Num }; range: string; situations: { id: string; label: string }[] }[]
  spells: { spellId: string; ability: Ability; bonus: Num; itemId?: string }[]; actions: { contentId: string; uses?: number }[]
  canUseMagicItems: boolean; languages: string[]; title?: string; problems: string[] }
equip(c: CharacterData, itemId: string, grip: 'worn'|'one'|'two', lookup: Lookup): { ok: true; inventory: OwnedItem[] } | { ok: false; mustRemove: string[] }
```

- [ ] Failing tests:
  - Modifiers: 1→−4, 9→−1, 10→0, 15→2, 18→4, 20→4.
  - Slots: STR 8 → 10, STR 16 → 16. 21 arrows → 2 slots. 150 pieces (90 gp + 60 cp) → 1 slot; 100 gp → 0.
  - AC, DEX 14: none → 12; leather → 13; leather + shield → 15; the same plus Shield of Faith → 17; unarmored Mage Armor → 14, and still 14 with a further +2 add.
  - **Combination matrix:** every class except the one tagged `level-0` × every ancestry from both sources resolves with no `problems`. Then a custom class and a custom ancestry defined in the test, each against all of the other.
  - An ancestry with a `spellcasting` block gives a Fighter that spell list.
  - An item with mods gains the effects of each mod; Finesse added to a longsword uses DEX when it is higher.
  - Shield + two-handed weapon → `{ ok: false, mustRemove: [...] }`.
  - Vicious Bite shows 1d6 extra on a bite attack and on no other.
  - Raising CON after level 1 leaves `hpMax` unchanged; an `attributes.hp.max` effect changes it.
  - A missing ref adds to `problems` and the rest of the sheet is still produced.
- [ ] Run; fail. Implement. Run; pass.
- [ ] Commit `feat: resolve and derive characters`.

### Task 5: Creation and level-up rules

**Files:** Create `shared/engine/level.ts` + test.

**Interfaces — Produces:**

```ts
type Rng = (sides: number) => number
rollAbilities(rng: Rng): Record<Ability, number>;  rollStartingGold(rng: Rng): number   // gp
xpToLevel(level: number): number
canLevelUp(c: CharacterData): boolean
startLevelUp(c: CharacterData, lookup: Lookup, newClass?: string): PendingChoice   // kind 'hp': hit die, 2 dice keep high with advantage
levelUp(c: CharacterData, lookup: Lookup, input: { hpDice: number[]; newClass?: string }): { character: CharacterData; pending: PendingChoice[] }
applyChoice(c: CharacterData, path: string, picked: string[], lookup: Lookup): CharacterData
randomCharacter(lookup: Lookup, rng: Rng, fixed?: Partial<CharacterData>): CharacterData
```

- [ ] Failing tests:
  - Level 1 with 12 XP → level 2 with 2 XP.
  - Level 0: HP is `max(CON modifier, 1)` and 0 gold. Level 0 → 1 needs `newClass` (without it throws `ClassRequired`), sets XP to 0, and replaces the level-0 HP.
  - Level 1 HP: roll 1 with CON −2 → 1. Level 2 adds exactly the roll, no CON.
  - Stout: `startLevelUp` asks for 2 dice keep high; `[3, 7]` on d8 adds 7.
  - Warlock at level 1 has a patron choice, then a roll on that patron's boon table; at level 3, `oneOf` boon or talent.
  - `distribute` 2: accepts `['str','str']` and `['str','dex']`, refuses three points.
  - Wizard 2→3: 1 tier-2 spell and a talent roll are pending; 3→4: 1 tier-2 spell and no talent roll.
  - Human at level 1 has two talent rolls pending.
  - A table result of "choose one of three" creates a `choose` pending.
  - `applyChoice` with an option not on the list throws `InvalidChoice`.
  - 500 `randomCharacter` runs with seeded randomness: none picks `level-0` unless fixed, none has `pending` or `problems`.
- [ ] Run; fail. Implement. Run; pass.
- [ ] Commit `feat: creation and level-up rules`.

### Task 6: Guided actions

**Files:** Create `shared/engine/actions/{attack,spell,ability,check,luck,index}.ts`, `shared/engine/announce.ts` + tests.

**Interfaces — Produces:**

```ts
type ActionRequest = { type: 'attack'|'spell'|'focus'|'ability'|'check'|'use-item'|'learn-scroll'; subject: string; targets: TargetRef[]; options?: { advantage?: -1|0|1; enabled?: string[]; hands?: 1|2 } }
type TargetRef = { participantId: string } | { other: string }      // other: enemy or anything without a participant
type Step =
  | { type: 'roll'; id: string; title: string; dice: Dice[]; bonus: number; parts: Part[]; dc?: number }
  | { type: 'confirm'; id: string; say: string; options: { id: string; label: string }[] }
  | { type: 'done'; summary: string; mutations: Mutation[] }
type Mutation =
  | { type: 'damage'|'heal'; target: TargetRef; amount: number }
  | { type: 'apply-effect'; target: TargetRef; sourceId: string; effects: Effect[]; duration: Duration }
  | { type: 'end-effect'; sourceId: string }                        // ends it on every target
  | { type: 'lose-spell'|'restore-spell'|'spend-use'; ref: string }   // '<spellId>', or '<itemId>:<spellId>' for a wand
  | { type: 'consume-item'|'break-item'; itemId: string; quantity?: number }
  | { type: 'spend-luck' }
  | { type: 'learn-spell'; spellId: string }                        // added to characters.extra_spells
type ActionInput = { dice: number[] } | { option: string } | { useLuck: true }
startAction(ctx: ActionContext, req: ActionRequest): { state: ActionState; step: Step }
advanceAction(ctx: ActionContext, state: ActionState, input: ActionInput): { state: ActionState; step: Step }
announce(m: Mutation, names: { caster: string; target: string; source: string }): string
```

```ts
type ActionContext = { participantId: string; character: CharacterData; sheet: Sheet; session: SessionState; lookup: Lookup; targets: Record<string, Sheet> }
type ActionState = { request: ActionRequest; stepId: string; phase: string; rolls: Record<string, number[]>; mutations: Mutation[] }   // plain JSON
type SessionState = { hp: number; status: 'up'|'down'|'died'; lostSpells: string[]; uses: Record<string, number>; luck: number; lights: Light[] }
type Light = { id: string; itemId?: string; label: string; endsAt: string }   // ISO time
```

**Luck:** if the player holds a token, a failed check and every damage roll are followed by a `confirm` step offering "Use luck" before `done`; using it repeats that roll once. Without a token the step is skipped.

**Scrolls and wands**, as in the release: the spell must be on the character's list, unless `canUseMagicItems` (from `allowAllItems`). `advanceAction` throws `InvalidInput` for the wrong number of dice or an impossible face.

- [ ] Failing tests:
  - Longsword, STR 14, Holy Weapon active, die 14 → total 17; `say` contains `17 to hit`; after Hit, 1d8 with bonus +1 from Holy Weapon.
  - Die 20 → 2d8 with the bonus counted once. Die 1, no luck token → miss without asking; with a token → offers luck first. Advantage asks for two d20 and `[4, 20]` is a critical.
  - Against a participant with AC 15, total 15 hits with no confirm step.
  - Shooting a bow consumes 1 arrow on a miss; 0 arrows → `startAction` throws `NoAmmunition`.
  - Tier-2 spell has DC 12; total 12 succeeds. Failure → `lose-spell`. Focus failure → `end-effect`, no `lose-spell`.
  - Learning from a scroll: total 15 → `learn-spell` and the scroll is consumed; 14 → only consumed. A spell of another alignment is refused.
  - Fighter with a wand → `NotUsable`; with "Allow Magic Items" → works.
  - Luck on damage: the second roll replaces the first.
  - Scroll consumed on success and on failure. Wand: failure loses it, die 1 breaks it.
  - Cure Wounds at level 3 asks for 2d6 and heals the target.
  - Failed spell, then luck, then success → mutations hold `spend-luck` and no `lose-spell`. No token → luck is refused.
  - `announce` for Warding Word on Bram: `Tell Bram: +2 AC for 5 rounds.`
  - A spell with neither formula nor effects ends with its text in `summary`.
  - Dice `[23]` on a d20 → `InvalidInput`.
- [ ] Run; fail. Implement. Run; pass.
- [ ] Commit `feat: guided actions and announcements`.

### Task 7: Accounts, characters and content API

**Files:** Create `server/routes/{auth,content,characters}.ts`, `shared/protocol.ts` + tests.

**Interfaces — Produces** (JSON, cookie `sid`: httpOnly, SameSite=Lax, not `Secure` because the LAN is http):

| Route | Does |
|---|---|
| `POST /api/auth/register` · `login` · `logout`, `GET /api/me` | name + 6-digit PIN; PIN hashed with `scrypt` and salt; token stored hashed |
| `GET /api/content?kind=&tag=&q=`, `GET /api/content/:id` | archived excluded from lists, still readable by ID |
| `POST /api/content`, `PUT` and `DELETE /api/content/:id` | custom only, owner only; `DELETE` archives |
| `GET`/`POST /api/characters`, `GET`/`PATCH`/`DELETE /api/characters/:id` | `GET :id` returns `{ character, sheet, pending }` |
| `POST /api/characters/:id/choices` · `level-up` · `xp` · `coins` · `items`, `PATCH`/`DELETE …/items/:itemId` | all through the engine |

`xp` takes a signed `delta`; `coins` takes `{ gp?, sp?, cp? }`, each signed. Both update in SQL (`xp = xp + delta`). Coins are not changed between kinds automatically. `GET :id/level-up` returns the HP roll to make; `POST` sends `{ hpDice, newClass? }`.

- [ ] Failing tests:
  - Another account gets 404 on a character's read and write.
  - Five wrong PINs for a name → 429 for one minute.
  - `PUT` on imported content → 403. Invalid content → 422 with `errors[].path`.
  - Gold `-1` with 0 gp → 409; balance stays 0. Ten parallel `+1 XP` requests → +10.
  - Archiving content used by a character leaves that sheet unchanged.
- [ ] Run; fail. Implement. Run; pass.
- [ ] Commit `feat: accounts, content and character API`.

### Task 8: Session state and effects across phones

**Files:** Create `server/session/{store,service,socket}.ts`; extend `shared/protocol.ts` + tests with real `socket.io-client` connections.

**Interfaces — Produces:**

```ts
type SessionView = { session: { id: string; code: string; status: string }; participants: { id: string; name: string; hasPhone: boolean; connected: boolean; status?: string }[]
  me: { participantId: string; character: CharacterData; sheet: Sheet; state: SessionState; effects: ActiveEffect[]; casting: ActiveEffect[]; pending?: { actionId: string; step: Step } }; log: { at: string; text: string }[] }
type ActiveEffect = { id: string; sourceId: string; targetName: string; casterName: string; effects: Effect[]; roundsLeft?: number; expiresAt?: string; focus: boolean }
// client → server, each with ack { ok: true, ... } | { ok: false, error: { code, message } }
'session:create' {} · 'session:join' { code, characterId } · 'session:add-person' { name } · 'session:start' {} · 'session:end' {}
'action:start' { actionId, request: ActionRequest } · 'action:advance' { actionId, stepId, input: ActionInput }
'turn:end' { actionId } · 'effect:dismiss' { actionId, effectId } · 'self:adjust' { actionId, hp?, luck?, xp?, gp?, sp?, cp? } · 'self:status' { actionId, status, hp? }
'light:toggle' { actionId, itemId }                                  // lights it, or puts it out; lit lights last `item.light.minutes`
// server → client
'session:view' SessionView     // participants, my sheet with active effects, pending step, log
'notice' { kind: 'received'|'applied'|'say'; text: string }
applyMutations(tx, sessionId, casterId, actionId, mutations): Promise<Notice[]>
```

Rules: spec §8. Every write runs in one transaction that locks the affected participant rows in ID order. `session_log` is unique on `(session_id, action_id, step_id)` and keeps `response`, so a repeat returns the first answer. One-step events use `step_id = 'only'`. An effect on someone who is not a participant is stored with `target_id` null and `target_name`. A focus spell always gets a row, even with no effects to apply (17 of the 50 core focus spells link none). The client makes `actionId` with `crypto.getRandomValues`. "Connected" means at least one live socket for that participant. Persistent values change on `characters` and `inventory` directly.

- [ ] Failing tests:
  - A casts Warding Word on B, both connected → B's AC +2 and `received`; A gets `applied` and no `say`.
  - The same with B disconnected → B's AC is +2 on rejoining; A gets `say` (Review Focus 2).
  - The same on a person at the table → A gets `say: "Tell Bram: +2 AC for 5 rounds."`, and after A's fifth `turn:end`, `say: "Tell Bram: Warding Word has ended."`
  - `turn:end` from B does not change the rounds left on A's spell.
  - One cast on B (phone), Bram (table) and an enemy → one applied, two sentences.
  - The same `action:advance` sent twice in parallel → applied once, same ack (Review Focus 1).
  - Two players damage B at the same moment, 3 and 4, from 10 HP → 3 (Review Focus 3).
  - A focus spell with no linked effects still asks its caster for the focus check at their next turn (after their `turn:end`); so does one cast on an enemy.
  - `light:toggle` on a torch → lit for 60 minutes and 1 torch fewer; toggling again puts it out.
  - Failed focus ends the effect on all targets. Caster going down does too.
  - Recasting refreshes to 5 rounds, AC still +2.
  - HP never goes below 0 or above maximum; 0 → `down`.
  - A socket cannot act for another participant or read another session → `FORBIDDEN`.
- [ ] Run; fail. Implement. Run; pass.
- [ ] Commit `feat: live sessions with effects across phones`.

### Task 9: Session lifecycle and persistence

**Files:** Modify `server/session/{store,service,socket}.ts` + tests.

**Interfaces — Consumes:** Task 8 events. **Produces:** `endSession(tx, sessionId): Promise<SessionSummary>` with XP, coin and item changes per character:
`type SessionSummary = { characters: { characterId: string; name: string; xp: number; gp: number; sp: number; cp: number; items: string[]; died: boolean }[] }`

- [ ] Failing tests:
  - After `session:end`: XP, coins, consumed items and broken state are kept; a new session starts at full HP, no lost spells, no effects, 0 luck.
  - Joining or acting on an ended session → `SESSION_ENDED`.
  - Joining a second live session with the same character → `ALREADY_PLAYING`; after the first session ends, joining works.
  - Rebuilding the app object mid-session (server restart) and rejoining returns the same HP, effects and pending step.
  - A light of 60 minutes is out after 60 minutes of server time (fake clock), with a notice to its owner.
  - Died in session 1 → can join session 2 (the default in spec §12).
  - Levelling up during a session raises maximum and current HP by the roll (from level 0 it replaces both).
  - Only the host can end the session. A lobby or live session without sockets for 12 hours ends by itself, so a forgotten one never locks a character.
- [ ] Run; fail. Implement. Run; pass.
- [ ] Commit `feat: session lifecycle`.

### Task 10: Web base, sign-in and library

**Files:** Create `web/src/{api,socket}.ts`, `web/src/ui/`, `web/src/screens/{SignIn,Library,ContentEditor}.tsx` + tests.

**Interfaces — Produces:** shared UI parts `NumberWithParts`, `DiceInput`, `ContentPicker`, `Notice`; `api` typed from `shared/protocol.ts`. Visual tokens in `web/src/ui/tokens.css`, following spec §10.

The editor adds, removes and edits blocks on any content, whatever its kind. "Start from" accepts several entries and merges their blocks: lists are joined; for single-value blocks the user picks one. Effect keys are chosen from a labelled list ("Armor Class", "Melee attack bonus"), with raw key entry under "Advanced".

- [ ] Failing tests:
  - Create a class with `hitDie` and a grant, save, and find it in the list.
  - Add a `spellcasting` block to an ancestry.
  - Start from Wizard + Fighter → asks which hit die to keep.
  - Circular grant → the server's message appears beside the block and nothing is lost from the form (Review Focus 4).
  - `DiceInput` for 2d20 refuses 23 and 0, and "Roll for me" fills both.
- [ ] Run; fail. Implement. Run; pass. Check at 360 px in a browser.
- [ ] Commit `feat: sign-in and content library`.

### Task 11: Character creation and sheet

**Files:** Create `web/src/screens/{Characters,Create,Sheet,LevelUp}.tsx`, `web/src/screens/create/` + tests.

**Interfaces — Consumes:** Task 7 routes, Task 10 parts. The wizard renders `pending` from the server; it knows nothing about specific classes.

- [ ] Failing tests:
  - Full path: abilities, Elf (asks 1 of 2 talents), Wizard (asks 3 tier-1 spells and the languages), background, gear → sheet.
  - Changing class after choosing spells drops only the choices that no longer apply.
  - "Randomise all" gives a complete character.
  - Equipping a shield with a two-handed weapon asks what to take off.
  - Adding a mod to an item changes the attack shown.
  - Warlock asks for a patron. A distribute choice lets two points go to one ability or two.
  - Level up shows the die, accepts its value, then the pending choices.
  - Reloading halfway through keeps the draft.
- [ ] Run; fail. Implement. Run; pass. Check at 360 px in a browser.
- [ ] Commit `feat: character creation and sheet`.

### Task 12: Play screen and whole-table test

**Files:** Create `web/src/screens/{Lobby,Play}.tsx`, `web/src/screens/play/`, `playwright.config.ts`, `tests/e2e/{table,solo}.spec.ts` + component tests.

**Interfaces — Consumes:** Task 8 and 9 events. Renders `Step` by its `type` only.

- [ ] Failing component tests: each `Step` type renders; `say` notices stay until dismissed; while disconnected a banner shows and actions are disabled; rejoining restores the pending step.
- [ ] Failing Playwright tests, 360 × 740 viewport, opened through the machine's LAN address and not `localhost` (Review Focus 5):
  - `table.spec.ts`: two phones and Bram at the table. A casts Warding Word on B → B's screen shows the new AC without a reload. A casts it on Bram → A sees the sentence. B closes the browser, A casts Holy Weapon on B, B returns and has it. End session → XP and gold are on both sheets, HP is reset.
  - `solo.spec.ts`: one phone, three people at the table; attack, spell, death, end.
- [ ] Run; fail. Implement. Run; pass.
- [ ] Run everything: `npm run typecheck && npm test && npm run build && npx playwright test`.
- [ ] Update the README with how to host a table: `npm run play`, the address to open, and the macOS firewall prompt.
- [ ] Commit `feat: play screen`.
