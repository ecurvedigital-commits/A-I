import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Every test file uses its own temporary database and folder, so the files can run side by side.
export default defineConfig({
  resolve: { alias: { '@pims/shared': path.resolve(import.meta.dirname, '../shared/src/index.ts') } },
  test: { include: ['tests/**/*.test.ts'], setupFiles: ['tests/env.ts'], testTimeout: 30_000, hookTimeout: 30_000, maxWorkers: 4 },
});
