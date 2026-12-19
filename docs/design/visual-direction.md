# Visual direction: pigment by firelight

Revised 2026-12-19 on the owner's instruction: **no borders on elements, simpler, pictures everywhere**. This replaces the earlier version; where an older brief or report disagrees, this file wins.
The design spec wins on behaviour. `PRODUCT.md` holds the product facts.

## The idea

People around a fire, marks made by hand on a dark wall with four earth pigments. The room is dim, so the screen is dark and warm, and **light falls on the one thing to do now**.

It lends type, colour, density and one signature move. Layout, navigation and controls stay the ones people already know from phones. Pictures do the describing: every class, spell, item and condition shows one. No stone textures, torn edges, parchment, flames, blackletter or frames around things.

**Signature move, the light:** the current step sits on the lightest ground (`ledge`) with the only solid ochre control on the screen. Everything else is one step darker. When the step changes, the light moves to the next one (about 220 ms). The eye always knows where to look.

Disciplines added after comparing other directions:
- From transit maps: one colour means one thing everywhere, always with an icon or word beside it.
- From star charts: importance is shown by size, on a fixed scale, before any colour.
- From full-screen media: one roll owns the whole phone screen while it lasts.
- From type specimens: big numbers carry the screen; ornament does not.

## Simple first

- **No borders.** No control, card, row, input, chip, tab, panel or picture has an outline, a border, or a line around or under it. No divider lines between rows or sections either. Things are told apart by ground (stone on cave, ledge on stone), space and pictures.
- A control is always on a ground different from the one behind it. An input is a filled `ledge` field on cave or stone. A picture sits on its own ground.
- Selected is an ochre fill with `cave` text, or a `ledge` ground plus an ochre tick. Wrong is red text with an icon beside the field. Off and on differ by fill and the position or presence of a mark.
- The one exception is the keyboard focus ring (`:focus-visible`), kept for people who do not use touch.
- One question or one job per screen, one main action. If a screen needs explaining, remove something. Show what is needed now; the rest opens in place on request.
- No ground inside a ground inside a ground. No decoration, no repeated labels, no helper text that only repeats the heading.

## Colour

| Token | Value | Use | Contrast on cave / stone / ledge |
|---|---|---|---|
| `cave` | `#17120f` | page ground | |
| `stone` | `#231b16` | cards, rows that can be tapped, bars | |
| `ledge` | `#32271f` | inputs, quiet buttons, the current step, selected item | |
| `bone` | `#f2e6d3` | text | 15.1 / 13.7 / 11.8 |
| `ash` | `#bda98f` | secondary text | 8.2 / 7.4 / 6.4 |
| `line` | `#8a745c` | marks that carry meaning without text (empty slot, off switch, empty tick), drawn as fills; never an edge | 4.2 / 3.8 / 3.3 |
| `ochre` | `#e9a83b` | main action, your turn, selection; `cave` text on it (9.0) | 9.0 / 8.2 / 7.0 |
| `red` | `#f0785a` | harm, failure, errors | 6.7 / 6.1 / 5.2 |
| `green` | `#9cc47a` | healing, benefit, success | 9.4 / 8.5 / 7.3 |
| `violet` | `#c3a2e6` | magic, focus, effects from a spell | 8.5 / 7.8 / 6.7 |
| `red-deep` `green-deep` `violet-deep` | `#8c2f1c` `#3f5c2b` `#553a78` | filled results; `bone` text on them | 6.7 / 6.1 / 7.5 for bone on each |

Because grounds are close in tone, every control also carries a word, an icon or a picture at full contrast: nobody has to see the ground to find it.

## Type

Both OFL-1.1, bundled from npm, latin subset, `font-display: swap`:
- **Grenze** (`@fontsource/grenze`, 500 and 700): character names, screen titles, large numbers, results. Never below 20 px, never in buttons, labels or running text.
- **Atkinson Hyperlegible Next** (`@fontsource-variable/atkinson-hyperlegible-next`): everything else. Made for legibility, which a dim table needs.

Scale: 14, 16, 18, 21, 25, 30, 36 px in rem, plus 56 and 88 for numbers on the sheet and in a roll. Text is 16 or more; 14 only for short secondary labels. Inputs are 16 or more so iOS does not zoom. Sentence case. Numbers that change keep a fixed width.

## Shape, space, depth, icons

- Spacing 4, 8, 12, 16, 24, 32, 48. Screen margin 16. Controls 48 high, main action 56.
- Radius 10 for controls and panels, 999 only for small tags. Depth is the three grounds; one soft shadow, only for sheets that rise over content.
- Lists are rows with a picture at the left, separated by space. Large picture cards are for picking (ancestry, class, talent). No card inside a card.
- Icons: one library with a free licence, bundled, one stroke. The seven dice are our own SVG shapes, so a d20 and a d8 are told apart by outline.

## Pictures

- Every entry, imported or homemade, has one, wherever it appears: lists, cards, the sheet, dice prompts, play. The name is always next to it in text, so the picture is decorative for a screen reader (`alt=""`).
- Illustrations (people, gods, places) and icons (spells, gear, conditions) get one treatment each, the same everywhere: same crops, coloured from the palette. The subject must read at row size (48 px).
- They sit flat on their ground: no frame, ring or shadow.
- They come from this app, never another site. Space is reserved before they load, so nothing jumps.

## Motion

150 to 250 ms, ease-out, only for state. Nothing waits for an animation to finish. Two authored moments:
1. **The die lands:** "Roll for me" tumbles the die for at most 700 ms and lands on the number; a tap skips it. A typed result lands at once. Then the total counts in and the outcome fills the panel.
2. **Something reaches you:** a friend's spell arrives as a banner in its pigment with who, what and how long, and the number it changes moves from old to new while its part is named.

With reduced motion both become an instant change with the same information.

## Screens

Phone: one column, main action fixed at the bottom inside the safe area. Wide: same order; the sheet and play views gain a second column, with content at most 1080 wide.

**Roll.** Takes the whole phone screen.
```
 x  Longsword                 vs Goblin
                d20
            (large die)
             [  14  ]            <- tap the die or the number
   +3    STR +2 · Holy Weapon +1
   ( Normal )( Advantage )( Disadvantage )
   [ ] Against giants  +1
 [ Roll for me ]        [    Next     ]
```
Entry is a grid of faces for d4 to d12, and a numeric keypad for d20, d100 and several dice. Result states differ by word, icon, shape and colour: *Hit* green, *Miss* muted, *Critical* ochre and larger, *Fumble* red. The sentence to say aloud is large and in quotes.

**Play.** HP and AC are the largest things, then active effects as rows with who cast them and rounds left, then actions grouped Attack, Cast, Check, Other. *End my turn* stays at the bottom. Below zero HP the screen changes wholly: what is happening, the roll to make, and who can help.

**Lobby.** The 4-letter code very large, to be read across a table. People as rows: name, and "With a phone" or "At the table".

**Create.** Two ways in: *Make one for me* and *I'll choose*. Then one question per screen: abilities, ancestry, class, background, gear, name. Options are large picture cards with a name and one plain sentence. Tapping one opens it in place, with one button that says what it does ("Be an Elf"), saves and moves on. Whatever a choice brings with it (a talent, spells, languages) is asked on the same screen, right under the choice. The hero stays in view: picture, name, HP, AC, six abilities. Steps are named and can be tapped; Back loses nothing. *Surprise me* is on every step, *Make your own* ends every list. Gear starts with the class kit already chosen and paid for; *Change gear* opens in place.

**Invent.** Pick a kind from picture cards, then something similar to start from (*Start empty* is last). Then one screen: the finished card as it will look in play; tap a part to change it there, never more than one layer deep. Powers are sentences with choices in them ("**+1** to **attack rolls** with **this item**"). Words of the table only: no "block", "grant", "effect", "scope", "tag" or "modifier". Keys and formulas live in one closed *Advanced* section.

**Sheet.** Name and class, HP, AC, the six abilities, then tabs: Actions, Gear, Spells, Story. Gear shows slots as boxes to fill. Any number opens its parts in place.

**Characters, library, sign-in.** Quiet lists with search. An empty characters screen offers *Make one for me* and *I'll choose*. The PIN has six boxes and a numeric keypad.

## Words

Plain and short, spoken to the player: "Roll a d20", "Tell Bram: +2 AC for 5 rounds", "Roll to stay conscious". Errors say what to do: "A d20 only goes up to 20". Buttons name their action.

## Before calling a screen done

Look at the running screen at 360x740 and 1280x800 in every state, and fix what you see. Then ask: is there a line around anything, and what could be removed?
