# Table Companion — Design

Status: **awaiting Ricardo's approval**. Nothing is built yet.

Labels: **[R]** Ricardo said it · **[S]** read in the source data/code · **[C]** my call, change it freely.

## 1. Intent

- [R] A phone-friendly web app that takes a character from creation through play: it says which dice to roll, and what happens when they are rolled.
- [R] Content (classes, ancestries, backgrounds, items) is not locked into a rigid structure. Anything new combines with anything that already exists.
- [R] Nobody has to carry another player's effects in their head. A casts on B → B's character changes. B has no phone → A gets the sentence to say out loud.

## 2. Goals

1. Create a character from the imported Shadowdark 4.1.3 and Unnatural Selection content, or from custom content.
2. Author custom content in the app by combining blocks (§5), without code changes.
3. Play a session on one phone, some phones or all phones, with the same screens.
4. Guide every roll: dice, modifier with its breakdown, target number, result, consequence.
5. Track XP, gold and items.

## 3. Non-goals

- Game Master tools, monster stat blocks, maps, initiative tracker. Enemies are "someone at the table": the app tells the player what to announce.
- Resuming an ended session.
- Internet hosting, public sign-up, native apps, offline play.
- Dice physics or 3D dice.
- Automating every spell's prose. Spells with a formula or a linked effect are automated [S: 66 of 156 core spells link an effect, 22 have a formula]; the others show their text to read aloud.

**Anti-goal:** a screen that makes a player look up a rule or do arithmetic the app could have done.

## 4. Constraints

| Constraint | Value | From |
|---|---|---|
| Frontend | React 19 | [R] |
| Database | PostgreSQL 17 in local Docker, host port **5434** | [R] Docker; [C] port, because 5433 is taken on this machine |
| Base rules | `foundryvtt-shadowdark` tag `release-4.1.3`, commit `758608a7caf2aab0f8f4811ac029d4e8ad2d886e` | [R] |
| Extra content | `foundryvtt-unnatural-selection` `develop`, commit `f31b703fc2bcd9a612439fdfdc30b077b28d8507` | [R] |
| Network | Phones reach the laptop over the same Wi-Fi, plain `http` | [C] |
| Licence | Code of both repos is MIT; the rules text is third-party. Keep imported text in `vendor/` and the local database: never commit or host it. | [S] |

Plain `http` on a LAN address is not a secure browser context: `crypto.randomUUID`, clipboard and screen wake lock are unavailable on the phones. The design does not use them.

## 5. Content model: blocks, not types

One `Content` shape for everything. `kind` only decides where it is listed; **any kind may carry any block**, and the rules engine reads blocks without looking at `kind`. That is what makes a new class work with an old ancestry: neither mentions the other.

| Block | Carries | Example |
|---|---|---|
| `effects` | Changes to a rules key: add / multiply / override / downgrade | Shield of Faith: `attributes.ac.value` add 2 |
| `grants` | Other content: fixed, "choose N from", "roll on table", one of several, or points to distribute; optionally at a level | Elf: choose 1 of 2 talents |
| `proficiency` | Armor and weapons usable | Wizard: no armor |
| `hitDie` | Hit die | Fighter `d8` |
| `spellcasting` | Ability, spell list, spells known by level and tier | Wizard L1: 3 tier-1 spells |
| `languages` | Fixed, common, rare, choose-from | Wizard: 2 common, 2 rare |
| `titles` | Title by level range and alignment | |
| `item` | Cost, slots, damage, armor, range, hands, ammunition, light, charges, `properties` | Longsword `d8`, 9 gp |
| `spell` | Tier, lists, range, duration, formula, effects applied to target | |
| `action` | Something the player can press: check, DC, uses, what is lost on failure | Class ability |
| `table` | Dice formula and ranged results; each result is text or grants | Fighter talents 2d6 |

- Content refers to other content by ID, or by query (`all weapons`, `tier 1 spells on list X`), so new content joins existing choices through its kind and tags.
- "Start from" copies blocks from one or several existing entries into a new one. That is how hybrids are made [C].
- Imported content is read-only; editing it creates a custom copy [C]. Custom content that a character uses can be archived, not deleted [C].

### Gear

The Unnatural Selection packs contain only 13 gear entries, 4 of them beast attacks [S]. The richer gear system is therefore ours:

- **Item + mods.** An owned item is base content plus any number of `property` entries attached to that copy: Longsword + Silvered + a custom "Humming". A property can hold effects, grants and actions, so any property works on any item.
- **Effect scope.** `this` (only rolls with this item), or the whole character while equipped or carried.
- **Situational effects.** Marked with a condition ("vs giants") and offered as a switch on the roll. Never applied silently.
- **Hands.** Two hands. Equipping something that needs a third names what must come off. Versatile weapons ask one-handed or two-handed.
- **Charges, ammunition, breakage, light** live on the owned copy or the session as in §7.
- **Slots** as in §6.

## 6. Rules to reproduce [S]

All read from the release code and data, unless marked.

- Modifier: `clamp(floor((score − 10) / 2), −4, +4)`.
- Gear slots: `10 + max(0, STR − 10)` + `slots` effects. Item uses `ceil(quantity / per_slot) × slots_used`, less `free_carry`. Coins are counted as pieces, whatever their kind: first 100 free, then 1 slot per 100 or part of it. 10 gems per slot.
- Effect order for a key: adds, multiplies, overrides (last applied wins). `downgrade` then caps the value; the release only uses it to cap an ability at 3. An add can also be dice (`d6` extra damage). An override therefore hides an add: Mage Armor (override 14) plus a +2 add gives 14.
- AC, in order: `10 + DEX`; best equipped armor with a base if higher (base + attribute modifier + armor modifier + `attributes.ac.<armor>` effects); plus equipped shields; if no armor, `attributes.ac.unarmored` effects; last, `attributes.ac.value` effects.
- Effect selectors for an item: `all`, its properties, base weapon or armor, its name slug, `this`.
- Attack: d20 + STR (melee) or DEX (ranged); finesse uses the better one; thrown weapons also get a ranged attack. Critical 20, fumble 1, damage dice ×2 (not the modifier); all three adjustable by effects. Ammunition drops by 1 on every shot, hit or miss; none left blocks the attack.
- Damage die upgrades step through d4, d6, d8, d10, d12.
- Advantage: 2d20 keep high. Disadvantage: keep low. Critical is judged on the kept die.
- Spell: d20 + casting modifier + bonuses against `10 + tier`. Failure: spell lost, except on a focus check. Scroll: consumed either way. Wand: lost on failure, broken on a critical failure. Learning from a scroll: DC 15, scroll consumed either way, spell kept for good on success. A character can use a scroll or wand only if the spell is on their list, or a talent allows all magic items.
- Luck token: spend to reroll a check or damage. A successful reroll gives a lost spell back.
- Level up at `level × 10` XP; surplus kept. Talent roll when the new level is odd. New spells = difference in the spells-known table. Human "Ambitious" gives one more roll on the class's talent table at level 1. Warlocks choose a patron and roll one boon at level 1; at later talent levels they choose boon or talent. Some traits roll the hit die with advantage.
- Creation: 3d6 per ability, 2d6 × 5 gp, Level 1 HP = `max(hit die + CON modifier, 1)`. It is fixed then: later CON changes do not alter it. Later levels add only the die roll, no CON.
- Level 0: HP = `max(CON modifier, 1)`, no gold. Reaching level 1 means choosing a class; XP returns to 0 and the level-1 HP replaces the old.

**No duration in the data:** 12 Unnatural Selection spells, plus Deadlight, which has no unit. The app says so and the effect stays until somebody ends it.

**Not in either source:** what happens at 0 HP. [C] The app shows "Down", the table decides, and the player presses **Back up** (enter HP) or **Died**. No death timer is automated until Ricardo supplies the rule.

## 7. Sessions and what persists

| Lives on the character (permanent) | Lives in the session (gone when it ends) |
|---|---|
| XP, gold, items with their mods, broken state [R] | Current HP, down/died |
| Name, level, abilities, talents, known spells, maximum HP [C]: XP means nothing without them | Active effects and focus |
| | Lost spells, spent ability uses and item charges |
| | Luck tokens, lit lights |

- Permanent things are saved the moment they change, so a crash loses nothing and there is no "save" step.
- Ended sessions cannot be reopened [R]. Reloading the phone during a live session returns to the same state [C].
- Starting a session sets full HP, all spells available, 0 luck tokens [C].
- A character can be in one live session at a time [C].
- **Death [open question, §12].** Default: death ends that character's session and does not carry over.

## 8. Phones, people and effects

A **participant** is in the session either *with a phone* (account + character) or *at the table* (just a name, typed by anyone).

| Target of A's action | What happens |
|---|---|
| Phone, connected | Server changes B's character. B sees who did what. A sees "Applied to B". |
| Phone, disconnected | Server changes B's character. A also gets the sentence to read. B sees it on return. |
| At the table, no phone | Nothing stored on a sheet. A gets the sentence to read, and another when it ends. |
| Enemy or other | A gets the sentence to read. |

- "One phone", "some phones" and "all phones" are not settings: the outcome is decided per target, so mixed tables work [C].
- The sentence states target, effect, number and duration: *"Tell Bram: +2 AC for 5 rounds."*
- Effects apply without asking B. B can end any effect on themselves [C].
- **Round-based effects tick when the caster presses "End my turn"** [C], so each player only manages what they cast. Minutes and hours use the server clock.
- Focus spells, including those with no tracked effect or cast on an enemy: the caster is asked for the focus check on their own turn. Failure, going down or dying ends the effect on every target.
- Same spell again on the same target refreshes it, no stacking [C].
- The server decides everything. Each action has an ID, so a double tap or a retry applies once.

In the core data the sampled +AC spells are self-only [S]. The "+AC on a friend" case is proved with a custom spell, **Warding Word**: tier 1, touch, 5 rounds, `attributes.ac.value` add 2. Holy Weapon and Cure Wounds cover it with core content.

## 9. Rolling

Every action is a short sequence the server drives: **choose → roll → confirm → result**.

```
┌────────────────────────────┐
│ Longsword attack           │
│ Roll  1d20                 │
│ +3   STR +2 · Holy Weapon +1│
│ [ ] Advantage [ ] vs giants│
│  Die shows: [ 14 ]         │
│  [Roll for me]   [Next]    │
├────────────────────────────┤
│ 17. Say: "17 to hit."      │
│  [Hit]  [Miss]  [Use luck] │
└────────────────────────────┘
```

- [C] Physical dice by default: the player types what the dice show, the app adds the rest. "Roll for me" is always there.
- Enemy AC is unknown to the app, so the player confirms hit or miss. Against a participant with a character, the app compares by itself.
- Impossible values (a 23 on a d20) are refused at the field.

## 10. Screens

Phone first, 360 px wide, readable in a dim room, touch targets at least 44 px.

1. **Sign in**: name + PIN (6 digits) [C].
2. **Characters**: list, create, open.
3. **Create**: abilities → ancestry → class → background → choices (talents, spells, languages) → gear → review. "Randomise" per step and for all. Steps show the blocks' effects as they are picked.
4. **Sheet**: stats with breakdowns, gear with slots and hands, spells, XP and gold, level up.
5. **Library**: browse, create from blocks, "start from", preview on any of my characters.
6. **Session**: lobby with a 4-letter code; play view with HP, AC, active effects, actions, End my turn; log of sentences.

## 11. Approaches considered

| Approach | For | Against |
|---|---|---|
| **A. Own app, shared TypeScript rules engine, server decides, content as blocks** — chosen [C] | Fits every requirement; rules testable without UI | Most to build |
| B. Rules in the browser, database as storage | Less server code | Two phones can disagree; a closed phone cannot receive effects |
| C. Build on Foundry VTT | Rules already exist | Needs a Foundry licence and host; desktop-oriented; not the React + Postgres app requested |

**Stack [C]:** one npm package, TypeScript throughout. Vite + React (replaces `react-scripts`, which is deprecated; only the unmodified template is lost), Fastify, Socket.IO, Drizzle + `pg`, Zod, Vitest, Playwright.

## 12. Open question for Ricardo

**When a character dies, is the character gone for good, or only out of that session?** The interview says only XP, gold and items carry over, which read literally means death does not. The default above follows that. If it should be permanent, Task 9 of the plan also sets `characters.died_at` on death, and the character list shows it as dead.

## 13. Left to the builder

Visual design within §10, component structure, query and index details, wording of labels, log layout.
