// Runs after "npm install". Web hosting has no separate build step, so on Linux the app is built here.
// On Windows, and in Docker (where the source is copied later), it does nothing.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (process.platform === 'linux' && existsSync('server/src/index.ts')) execSync('npm run build', { stdio: 'inherit' });
