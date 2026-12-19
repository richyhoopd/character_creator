import { describe, expect, it } from 'vitest';
import { createDb } from '../db/client';
import { DATABASE_URL } from '../config';
import { assertTestDatabaseUrl, truncateAll } from './test-db';

describe('test database guard', () => {
  it('accepts only characters_test urls', () => {
    expect(() => assertTestDatabaseUrl('postgres://u:p@localhost:5434/characters_test')).not.toThrow();
    expect(() => assertTestDatabaseUrl('postgres://u:p@localhost:5434/characters')).toThrow(/characters_test/);
  });

  it('refuses to truncate a connection to another database', async () => {
    const dev = createDb(DATABASE_URL);
    try {
      await expect(truncateAll(dev)).rejects.toThrow(/not characters_test/);
    } finally {
      await dev.$client.end();
    }
  });
});
