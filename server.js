// Entry file for web hosting such as Hostinger. "npm install" builds the app there (see scripts/hosting-build.mjs).
// There is no top-level "await" on purpose: some hosts load this file with require(), which does not allow it.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
if (!existsSync(new URL('server/dist/index.js', import.meta.url)) || !existsSync(new URL('client/dist/index.html', import.meta.url))) {
  execSync('npm run build', { cwd: root, stdio: 'inherit' });
}
import('./server/dist/index.js').catch((err) => { console.error(err); process.exit(1); });
