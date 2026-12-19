import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  test: {
    projects: [
      {
        // Node tests. Server files share characters_test, so they run one at a time.
        test: {
          name: 'server',
          environment: 'node',
          include: ['server/**/*.test.ts'],
          setupFiles: ['server/test/setup.ts'],
          globalSetup: ['server/test/global-setup.ts'],
          fileParallelism: false,
          globals: true,
        },
      },
      {
        test: {
          name: 'shared',
          environment: 'node',
          // describe.test.ts reads the imported files, which needs node's own URL.
          include: ['shared/**/*.test.ts', 'web/src/library/describe.test.ts'],
          globals: true,
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['web/**/*.test.{ts,tsx}'],
          exclude: ['web/src/library/describe.test.ts'],
          setupFiles: ['web/src/test/setup.ts'],
          globals: true,
        },
      },
    ],
  },
});
