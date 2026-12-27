/* Makes a backup immediately: npm run backup */
import { backup } from './jobs/backup.ts';

console.log('Backup saved:', await backup());
