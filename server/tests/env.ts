import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Set before the app reads its configuration. Real settings in .env never overrule these.
const base = mkdtempSync(path.join(tmpdir(), 'pims-test-'));
const db = `pims_test_${path.basename(base).replace(/[^a-zA-Z0-9]/g, '')}`;
Object.assign(process.env, {
  NODE_ENV: 'test', HOST: '127.0.0.1', MONGO_URL: `mongodb://127.0.0.1:27018/${db}?replicaSet=rs0`, SESSION_SECRET: 'x'.repeat(40),
  FILE_ROOTS: path.join(base, 'files'), ALLOW_LOCAL_PATHS: 'true', DATA_DIR: path.join(base, 'app'), HTTPS_PFX: '', BACKUP_DIR: '', PIMS_TEST_BASE: base,
});
