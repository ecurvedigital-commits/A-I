// Installs or removes the "PIMS" Windows service. Run in a terminal "as administrator".
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodeWindows from 'node-windows';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'server', 'dist', 'index.js');
const action = process.argv[2];
if (!['install', 'uninstall'].includes(action)) throw new Error('Use: npm run service:install or npm run service:uninstall');
if (action === 'install' && (!existsSync(script) || !existsSync(path.join(root, '.env')))) throw new Error('Create .env and run "npm run build" first.');

const service = new nodeWindows.Service({
  name: 'PIMS', description: 'A+I PIMS - Production Personnel Portal', script, workingDirectory: root, nodeOptions: [], env: [{ name: 'NODE_ENV', value: 'production' }],
});
service.on('install', () => { console.log('Service "PIMS" installed.'); service.start(); });
service.on('start', () => console.log('Service "PIMS" started. Now set its account in services.msc (see README).'));
service.on('alreadyinstalled', () => console.log('The service is already installed.'));
service.on('uninstall', () => console.log('Service "PIMS" removed. Data was not touched.'));
service.on('error', (err) => { console.error(err); process.exitCode = 1; });
service[action]();
