// Loads .env when present; falls back to the local-development defaults of .env.example.
try {
  process.loadEnvFile('.env');
} catch {
  // no .env file: defaults below apply
}

export const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://characters:characters@localhost:5434/characters';
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://characters:characters@localhost:5434/characters_test';
export const PORT = Number(process.env.PORT ?? 3000);
export const HOST = process.env.HOST ?? '0.0.0.0';
/**
 * Set where a proxy in front of the app ends https and writes `X-Real-IP` and `X-Forwarded-Proto` itself, as Railway does.
 * Never set it without one: anybody could then write those headers.
 */
export const BEHIND_PROXY = process.env.BEHIND_PROXY === '1';
