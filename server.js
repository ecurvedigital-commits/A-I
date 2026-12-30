// Entry file for web hosting such as Hostinger. "npm install" builds the app there (see scripts/hosting-build.mjs).
// There is no top-level "await" on purpose: some hosts load this file with require(), which does not allow it.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const NEEDED = ['MONGO_URL', 'SESSION_SECRET', 'FILE_ROOTS', 'BEHIND_PROXY', 'HOST', 'ALLOW_LOCAL_PATHS', 'DATA_DIR'];

/** What went wrong, for the person who fills in the settings. Never shows a value: the page is public. */
function reason(err) {
  const text = `${err?.name} ${err?.message}`;
  const url = process.env.MONGO_URL ?? '';
  if (/SESSION_SECRET|FILE_ROOTS|HTTPS_PFX/.test(text)) return err.message + (text.includes('HTTPS_PFX') ? ' On web hosting set BEHIND_PROXY=true instead.' : '');
  if (!url) return 'MONGO_URL is missing.';
  if (!/^mongodb(\+srv)?:\/\//.test(url)) return 'MONGO_URL must start with mongodb+srv:// (no quotes, no spaces, and not "MONGO_URL=" again).';
  if (/YAHAN_PASSWORD|<|>/.test(url)) return 'MONGO_URL still has a placeholder where the password must be.';
  if (/bad auth|Authentication failed/i.test(text)) return 'MONGO_URL: the database user name or password is wrong.';
  if (/not authorized|not allowed to do action/i.test(text)) return 'The database user has no rights on this database. Check the name after ".net/" in MONGO_URL.';
  if (/ServerSelection|ENOTFOUND|querySrv|ETIMEOUT|ECONNREFUSED/.test(text)) return 'The database cannot be reached. Check the cluster address in MONGO_URL and allow 0.0.0.0/0 under Network Access in Atlas.';
  return `The app stopped with ${err?.name ?? 'an error'} ${err?.code ?? ''}. The runtime log has the details.`;
}

function showProblem(err) {
  console.error(err);
  const missing = NEEDED.filter((key) => !process.env[key]?.trim());
  const lines = ['The app could not start.', '', reason(err), ...(missing.length ? ['', `Settings that are missing: ${missing.join(', ')}`] : []), '', 'Correct the environment variables, then restart the app.'];
  http.createServer((_req, res) => {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(lines.join('\n'));
  }).listen(Number(process.env.PORT) || 4000, process.env.HOST || '127.0.0.1');
  // Then stop, so the host starts the app again. A short database outage repairs itself this way.
  setTimeout(() => process.exit(1), 60_000);
}

try {
  const root = fileURLToPath(new URL('.', import.meta.url));
  if (!existsSync(new URL('server/dist/index.js', import.meta.url)) || !existsSync(new URL('client/dist/index.html', import.meta.url))) {
    execSync('npm run build', { cwd: root, stdio: 'inherit' });
  }
  import('./server/dist/index.js').catch(showProblem);
} catch (err) {
  showProblem(err);
}
