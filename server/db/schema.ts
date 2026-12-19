import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { SessionSummary } from '../../shared/protocol';
import type { Baseline } from '../session/summary';

const id = () => uuid('id').primaryKey().defaultRandom();

export const accounts = pgTable(
  'accounts',
  {
    id: id(),
    name: text('name').notNull(),
    pinHash: text('pin_hash').notNull(),
  },
  (t) => [uniqueIndex('accounts_name_lower_uq').on(sql`lower(${t.name})`)],
);

export const authTokens = pgTable('auth_tokens', {
  tokenHash: text('token_hash').primaryKey(),
  accountId: uuid('account_id')
    .notNull()
    .references(() => accounts.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const content = pgTable('content', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  source: text('source').notNull(),
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
  data: jsonb('data').notNull(),
  ownerId: uuid('owner_id').references(() => accounts.id),
  archived: boolean('archived').notNull().default(false),
  /** Not finished: only its owner sees it, and no character can have it. */
  draft: boolean('draft').notNull().default(false),
});

export const characters = pgTable('characters', {
  id: id(),
  accountId: uuid('account_id')
    .notNull()
    .references(() => accounts.id),
  name: text('name').notNull(),
  level: integer('level').notNull(),
  xp: integer('xp').notNull().default(0),
  gp: integer('gp').notNull().default(0),
  sp: integer('sp').notNull().default(0),
  cp: integer('cp').notNull().default(0),
  abilities: jsonb('abilities').notNull(),
  // content ids (class, ancestry, background, ...); no FK on arrays, the server checks on write
  sources: text('sources').array().notNull().default(sql`'{}'::text[]`),
  choices: jsonb('choices').notNull().default(sql`'{}'::jsonb`),
  extraSpells: text('extra_spells').array().notNull().default(sql`'{}'::text[]`),
  alignment: text('alignment'),
  // HP gained at each level; level 1 already includes CON
  hpGains: jsonb('hp_gains').notNull().default(sql`'[]'::jsonb`),
});

export const inventory = pgTable(
  'inventory',
  {
    id: id(),
    characterId: uuid('character_id')
      .notNull()
      .references(() => characters.id),
    contentId: text('content_id')
      .notNull()
      .references(() => content.id),
    mods: text('mods').array().notNull().default(sql`'{}'::text[]`),
    quantity: integer('quantity').notNull().default(1),
    grip: text('grip'),
    broken: boolean('broken').notNull().default(false),
    stashed: boolean('stashed').notNull().default(false),
  },
  (t) => [check('inventory_grip_ck', sql`${t.grip} in ('worn', 'one', 'two')`)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    code: text('code').notNull(),
    hostAccountId: uuid('host_account_id')
      .notNull()
      .references(() => accounts.id),
    status: text('status').notNull().default('lobby'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    // when a phone was last known to be connected; a session nobody comes back to ends by itself
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    summary: jsonb('summary').$type<SessionSummary>(),
  },
  (t) => [check('sessions_status_ck', sql`${t.status} in ('lobby', 'active', 'ended')`)],
);

export const participants = pgTable(
  'participants',
  {
    id: id(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id),
    name: text('name').notNull(),
    accountId: uuid('account_id').references(() => accounts.id),
    characterId: uuid('character_id').references(() => characters.id),
    live: boolean('live').notNull().default(true),
    state: jsonb('state').notNull().default(sql`'{}'::jsonb`),
    // what the character had when the session began, for the summary at the end
    baseline: jsonb('baseline').$type<Baseline>(),
  },
  (t) => [
    // one live participation per character; endSession clears `live` in the same transaction
    uniqueIndex('participants_one_live_per_character_uq')
      .on(t.characterId)
      .where(sql`${t.live}`),
  ],
);

export const activeEffects = pgTable('active_effects', {
  id: id(),
  sessionId: uuid('session_id')
    .notNull()
    .references(() => sessions.id),
  // null when the target is not a participant (a monster, a door); targetName is always set
  targetId: uuid('target_id').references(() => participants.id),
  targetName: text('target_name').notNull(),
  casterId: uuid('caster_id')
    .notNull()
    .references(() => participants.id),
  sourceContentId: text('source_content_id')
    .notNull()
    .references(() => content.id),
  effects: jsonb('effects').notNull(),
  roundsLeft: integer('rounds_left'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  focus: boolean('focus').notNull().default(false),
});

export const pendingActions = pgTable('pending_actions', {
  id: id(),
  participantId: uuid('participant_id')
    .notNull()
    .references(() => participants.id),
  // includes the client's action id
  state: jsonb('state').notNull(),
});

export const sessionLog = pgTable(
  'session_log',
  {
    id: id(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id),
    actionId: text('action_id').notNull(),
    stepId: text('step_id').notNull(),
    entry: jsonb('entry').notNull(),
    response: jsonb('response').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('session_log_action_step_uq').on(t.sessionId, t.actionId, t.stepId)],
);
