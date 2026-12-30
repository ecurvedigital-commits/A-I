import type { Role } from '@pims/shared';

/**
 * The menu entries each role sees. To bring a hidden page back, add its address here.
 * This only decides what is shown: what a person may do is checked on the server.
 */
const TABS: Record<Role, string[]> = {
  ADMIN: ['/', '/projects', '/registers', '/tasks', '/tokens', '/inbox', '/admin/users', '/admin/members'],
  ARCHITECT: ['/', '/tasks', '/tokens', '/inbox'],
  DRAFTSMAN: ['/', '/tokens', '/inbox'],
};
export const hasTab = (role: Role | undefined, to: string) => !!role && TABS[role].includes(to.split('?')[0]!);
