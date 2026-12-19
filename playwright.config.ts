import { defineConfig } from '@playwright/test';
import { networkInterfaces } from 'node:os';
import { TEST_DATABASE_URL } from './server/config';
import { assertTestDatabaseUrl } from './server/test/test-db';

assertTestDatabaseUrl(TEST_DATABASE_URL);

const PORT = 3100;
// As on the phones around the table: by address and without HTTPS, where a browser offers less than on localhost.
const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
if (!lan) throw new Error('The browser tests open the app by its network address. Connect to a network first.');
const baseURL = `http://${lan}:${PORT}`;

export default defineConfig({
  testDir: 'tests/e2e',
  // One database, so one at a time. Never at the same time as `npm test`, which empties the same one.
  workers: 1,
  fullyParallel: false,
  reporter: 'list',
  use: { baseURL, viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, trace: 'retain-on-failure' },
  webServer: {
    command: 'npx tsx tests/e2e/server.ts',
    url: baseURL,
    env: { DATABASE_URL: TEST_DATABASE_URL, PORT: String(PORT) },
    reuseExistingServer: false,
    timeout: 120_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
