# Product

<!-- impeccable:product-schema 1 -->

> Written without an interview: the owner asked for the work to continue unattended. Facts come from `docs/superpowers/specs/2026-12-19-table-companion-design.md` and the owner's messages. Lines marked (inferred) are not confirmed.

## Platform

web

## Stack

React 19, Vite and TypeScript in the browser; Fastify, Socket.IO and PostgreSQL on the server. Approved by the owner.

## Users

Friends playing Shadowdark together around one physical table. Each has a phone, or only one of them does. They glance at the phone between talking, rolling dice and listening to the game master. Some are playing for the first time (inferred).

## Product Purpose

Make a character, then at the table say which dice to roll and what happens. Success: nobody needs the rulebook to take a turn, and a spell cast on a friend shows up on the friend's phone.

## Positioning

The player rolls real dice and tells the app what they show; the app works out the rest and puts the consequence on the right person's phone, or gives a sentence to read aloud to someone without one. Invented classes, ancestries, backgrounds and items follow the same rules as the official ones.

## Operating Context

A dim room, a shared table, real polyhedral dice, one hand often busy. Phones join over the local network by plain http, or over the internet. Sessions last hours; phones lock and reconnect.

## Capabilities and Constraints

- Sign in with a name and a 6-digit PIN; join a session with a 4-letter code.
- Characters with explained numbers, gear slots, spells, XP, gold and level up.
- A content library where entries are made of blocks and can be previewed on a character.
- Phone first at 360 px, touch targets of at least 44 px, interface text in English.
- Fonts and icons are bundled; nothing is loaded from other sites.
- Imported rules texts are third-party: never committed and never hosted.

## Brand Commitments

Working name: Table Companion. The owner asks for a clean, understandable interface, very professional and simple to use, with the interaction quality of an award-winning game, worthy of this genre. No Shadowdark logo, art or book scans.

## Evidence on Hand

Real content entries from two open-source packages, in the local database. No testimonials, user counts or screenshots from real sessions exist; do not invent any.

## Product Principles

1. The table comes first: one glance, one decision, then eyes back on people.
2. Every number can explain itself.
3. The app never takes the dice away from the player.
4. What happens to you is shown to you, with who did it.
5. Homebrew is not second class.

## Accessibility & Inclusion

Readable in a dim room (WCAG AA contrast), visible focus, labelled controls, state never shown by colour alone, reduced motion respected.
