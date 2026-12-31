import type { ReactNode } from 'react';
import { AppBar, Badge, Box, Button, Drawer, List, ListItemButton, ListItemIcon, ListItemText, ListSubheader, Toolbar, Typography } from '@mui/material';
import Article from '@mui/icons-material/ArticleOutlined';
import DashboardIcon from '@mui/icons-material/DashboardOutlined';
import Assignment from '@mui/icons-material/AssignmentOutlined';
import BarChart from '@mui/icons-material/CalendarViewWeekOutlined';
import EditNote from '@mui/icons-material/EditNoteOutlined';
import FactCheck from '@mui/icons-material/FactCheckOutlined';
import FolderOpen from '@mui/icons-material/FolderOpenOutlined';
import Groups from '@mui/icons-material/GroupsOutlined';
import InboxIcon from '@mui/icons-material/InboxOutlined';
import ListAlt from '@mui/icons-material/ListAltOutlined';
import LocalShipping from '@mui/icons-material/LocalShippingOutlined';
import Person from '@mui/icons-material/PersonOutlined';
import ReportProblem from '@mui/icons-material/ReportProblemOutlined';
import TokenIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import Settings from '@mui/icons-material/SettingsOutlined';
import { Link, NavLink } from 'react-router';
import type { Role } from '@pims/shared';
import { api } from '../api/client';
import type { Inbox } from '../api/types';
import { Alerts } from '../components/Alerts';
import { label } from '../components/format';
import { useAction, useApi, useAppInfo } from '../hooks/data';
import { hasTab } from './tabs';

type Item = [string, string, ReactNode];
const work: Item[] = [['/', 'Dashboard', <DashboardIcon />], ['/projects', 'Projects', <FolderOpen />], ['/registers', 'Registers', <Article />], ['/tasks', 'Tasks', <Assignment />], ['/tokens', 'Tokens', <TokenIcon />], ['/verify', 'Entries to verify', <FactCheck />], ['/team', 'Daily reports', <EditNote />], ['/weekly', 'Weekly reports', <BarChart />], ['/hurdles', 'Hurdles', <ReportProblem />], ['/transmittals', 'Transmittals', <LocalShipping />], ['/inbox', 'Inbox', <InboxIcon />]];
const admin: Item[] = [['/admin/users', 'Users', <Person />], ['/admin/members', 'Project members', <Groups />], ['/admin/codes', 'Code lists', <ListAlt />], ['/admin/settings', 'Settings', <Settings />]];
const own: Item[] = [['/my-work', 'My Work', <Assignment />], ['/daily-report', 'My daily report', <EditNote />]];
const staff = (role: Role): Item[] => [['/', 'My Work', <DashboardIcon />], ['/tasks', 'Tasks', <Assignment />], ['/tokens', role === 'DRAFTSMAN' ? 'My Tokens' : 'Tokens', <TokenIcon />], ['/daily-report', 'Daily Report', <EditNote />], ['/projects', 'Projects', <FolderOpen />], ['/weekly', 'Weekly Report', <BarChart />], ['/inbox', 'Inbox', <InboxIcon />]];
const architect: Item[] = [['/registers', 'All registers', <Article />], ['/verify', 'Verify entries', <FactCheck />], ['/hurdles', 'Hurdles', <ReportProblem />], ['/team', 'Team reports', <Groups />], ['/transmittals', 'Transmittals', <LocalShipping />]];
const WIDTH = 236;

export function MainLayout({ user, children }: { user: { name: string; role: Role }; children: ReactNode }) {
  const unread = useApi<Inbox>('/notifications').data?.unread ?? 0;
  const info = useAppInfo();
  const logout = useAction(() => api.post('/auth/logout'), undefined, () => window.dispatchEvent(new Event('pims-logged-out')));
  const heading = (text: string) => <ListSubheader sx={{ lineHeight: '34px', mt: 1, bgcolor: 'transparent', color: '#a9b8ef', position: 'static' }}>{text}</ListSubheader>;
  const items = (list: Item[]) => list.filter(([to]) => hasTab(user.role, to)).map(([to, text, icon]) => (
    <ListItemButton key={to} component={NavLink} to={to} end={to === '/'} sx={{ mx: 1, my: 0.25, borderRadius: 999, py: 0.4, color: '#dfe5fb', '& svg': { color: '#a9b8ef' }, '&:hover': { bgcolor: 'rgba(255,255,255,.1)' }, '&.active': { bgcolor: 'secondary.main', color: 'text.primary', '& svg': { color: 'text.primary' }, '& .MuiTypography-root': { fontWeight: 600 } } }}>
      <ListItemIcon sx={{ minWidth: 38 }}>{to === '/inbox' ? <Badge badgeContent={unread} color="error">{icon}</Badge> : icon}</ListItemIcon><ListItemText primary={text} />
    </ListItemButton>
  ));
  const group = (text: string, list: Item[]) => list.some(([to]) => hasTab(user.role, to)) && <>{heading(text)}{items(list)}</>;
  return (
    <Box sx={{ display: 'flex' }}>
      <AppBar position="fixed" color="inherit" elevation={0} className="no-print" sx={{ width: `calc(100% - ${WIDTH}px)`, ml: `${WIDTH}px`, borderBottom: 1, borderColor: 'divider' }}>
        <Toolbar variant="dense" sx={{ gap: 1.5, justifyContent: 'flex-end' }}>
          <Alerts />
          <span className="flex size-8 items-center justify-center rounded-full bg-blueprint font-din font-semibold text-white" aria-hidden>{user.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
          <Typography sx={{ lineHeight: 1.2 }}><strong>{user.name}</strong><Typography component="span" color="text.secondary" sx={{ display: 'block', fontSize: '.85em' }}>{label(user.role)}</Typography></Typography>
          <Button component={Link} to="/password" size="small">Password</Button>
          <Button size="small" variant="outlined" onClick={() => logout.mutate()}>Log out</Button>
        </Toolbar>
      </AppBar>
      <Drawer variant="permanent" className="no-print" sx={{ width: WIDTH, flexShrink: 0, '& .MuiDrawer-paper': { width: WIDTH, boxSizing: 'border-box', border: 0, color: '#fff' } }} slotProps={{ paper: { className: 'blueprint' } }}>
        <div className="flex items-center gap-3 px-5 pt-4 pb-2"><img src="/icon.svg" width={36} height={36} alt="" /><span className="font-din text-xl font-semibold">{info?.studioName ?? 'A+I'} PIMS</span></div>
        <List component="nav" aria-label="Main menu">
          {user.role === 'ADMIN' ? <>{items(work)}{group('My own work', own)}{group('Administration', admin)}</> : items(staff(user.role))}
          {user.role === 'ARCHITECT' && group('Architect', architect)}
        </List>
      </Drawer>
      <Box component="main" sx={{ flex: 1, minWidth: 0, p: 3, '@media print': { p: 0 } }}><Toolbar variant="dense" className="no-print" /><Box sx={{ maxWidth: 1440, mx: 'auto' }}>{children}</Box></Box>
    </Box>
  );
}
