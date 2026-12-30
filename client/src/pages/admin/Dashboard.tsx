import type { ReactNode } from 'react';
import { Button, ButtonBase, Tooltip, Typography } from '@mui/material';
import Article from '@mui/icons-material/ArticleOutlined';
import Assignment from '@mui/icons-material/AssignmentOutlined';
import CalendarViewWeek from '@mui/icons-material/CalendarViewWeekOutlined';
import EditNote from '@mui/icons-material/EditNoteOutlined';
import FactCheck from '@mui/icons-material/FactCheckOutlined';
import FolderOpen from '@mui/icons-material/FolderOpenOutlined';
import Groups from '@mui/icons-material/GroupsOutlined';
import InboxIcon from '@mui/icons-material/InboxOutlined';
import ListAlt from '@mui/icons-material/ListAltOutlined';
import LocalShipping from '@mui/icons-material/LocalShippingOutlined';
import Person from '@mui/icons-material/PersonOutlined';
import RateReview from '@mui/icons-material/RateReviewOutlined';
import ReportProblem from '@mui/icons-material/ReportProblemOutlined';
import Settings from '@mui/icons-material/SettingsOutlined';
import { Link } from 'react-router';
import type { Inbox, Named } from '../../api/types';
import { Empty, Loaded } from '../../components/Feedback';
import { label, showDate, showHours, showTime, today } from '../../components/format';
import { Lottie } from '../../components/Lottie';
import { Section } from '../../components/Page';
import { useApi } from '../../hooks/data';
import { hasTab } from '../../layouts/tabs';

type Count = { status: string; count: number };
interface Data {
  counts: Record<'projects' | 'registers' | 'toVerify' | 'tasks' | 'reviews' | 'reportsToday' | 'staff' | 'hoursWeek' | 'hurdles' | 'transmittals' | 'users' | 'members' | 'codes' | 'overdue' | 'blocked', number>;
  issue: Count[]; tasks: Count[]; hours: { date: string; hours: number }[]; missing: string[];
  activity: { _id: string; action: string; at: string; userId: Named | null }[];
}

/** One cell of a panel, like a field in a drawing's title block. */
function Cell({ to, icon, name, value, note, alert }: { to: string; icon: ReactNode; name: string; value?: ReactNode; note: string; alert?: boolean }) {
  return (
    <ButtonBase component={Link} to={to} sx={{ display: 'block', textAlign: 'left', px: 2.5, py: 2, bgcolor: 'background.paper', '&:hover': { bgcolor: '#f4f7ff' }, '&:focus-visible': { zIndex: 1, outlineOffset: -3 } }}>
      <span className="flex items-center gap-2 font-semibold text-blueprint">{icon}{name}</span>
      {value !== undefined && <span className="mt-2 block font-din text-[2.1rem] leading-none font-semibold text-ink">{value}</span>}
      <span className={`mt-1.5 block text-sm ${alert ? 'font-semibold text-redline' : 'text-muted'}`}>{note}</span>
    </ButtonBase>
  );
}
const Panel = ({ title, columns, children }: { title: string; columns: string; children: ReactNode }) => (
  <section className="mb-6"><Typography variant="h2" sx={{ mb: 1.25 }}>{title}</Typography>
    <div className={`grid gap-px overflow-hidden rounded-[14px] border border-solid border-line bg-line ${columns}`}>{children}</div></section>
);

/** The real order in which a drawing moves from planned to issued. */
function Pipeline({ stages }: { stages: Count[] }) {
  return (
    <ol className="m-0 grid list-none grid-cols-7 gap-1 p-0">{stages.map((s, i) => (
      <li key={s.status} className={`px-6 py-3 ${s.count ? (s.status === 'CORRECTION_REQUIRED' ? 'bg-redline text-white' : s.status === 'ISSUED' ? 'bg-trace text-ink' : 'bg-white text-ink') : 'bg-white/12 text-white'}`}
        style={{ clipPath: `polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%${i ? ', 14px 50%' : ''})` }}>
        <span className="block font-din text-2xl leading-none font-semibold">{s.count}</span><span className="mt-1 block text-sm leading-tight">{label(s.status)}</span>
      </li>))}</ol>
  );
}

/** One measure, one colour; every bar has its value beside it. */
function Bars({ rows }: { rows: Count[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="m-0 list-none space-y-2.5 p-0">{rows.map((r) => (
      <Tooltip key={r.status} title={`${label(r.status)}: ${r.count}`} placement="right"><li className="grid grid-cols-[90px_1fr] items-center gap-3">
        <span className="text-muted">{label(r.status)}</span>
        <span className="flex items-center gap-2"><span className="h-4 rounded-r bg-blueprint transition-[width] duration-500" style={{ width: `${(r.count / max) * 85}%`, minWidth: r.count ? 4 : 0 }} /><span className="font-semibold tabular-nums">{r.count}</span></span>
      </li></Tooltip>))}</ul>
  );
}
function HoursChart({ days }: { days: Data['hours'] }) {
  const max = Math.max(1, ...days.map((d) => d.hours));
  return (
    <ul className="m-0 grid list-none grid-cols-7 gap-2 p-0">{days.map((d) => (
      <Tooltip key={d.date} title={`${showDate(d.date)}: ${showHours(d.hours)}`}><li className="text-center">
        <span className="flex h-36 flex-col items-center justify-end border-0 border-b border-solid border-line"><span className="text-sm font-semibold">{d.hours > 0 && showHours(d.hours)}</span><span className="w-6 rounded-t bg-blueprint" style={{ height: `${(d.hours / max) * 80}%` }} /></span>
        <span className="mt-1 block text-sm text-muted">{new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}</span>
      </li></Tooltip>))}</ul>
  );
}

const create = [['/projects/new', 'New project'], ['/registers?new=1', 'New register entry'], ['/transmittals?new=1', 'New transmittal'], ['/admin/users?new=1', 'New user'], ['/admin/members', 'Add project member']];

export function Dashboard() {
  const reports = hasTab('ADMIN', '/team');
  const unread = useApi<Inbox>('/notifications').data?.unread ?? 0;
  return (
    <Loaded query={useApi<Data>('/dashboard')}>{({ counts: c, ...d }) => (
      <>
        <header className="blueprint mb-6 rounded-[18px] p-6 text-white">
          <div className="mb-5 flex flex-wrap items-center gap-6"><Lottie name="blueprint" size={150} loop={false} />
            <div className="min-w-[260px] flex-1"><Typography variant="h1" sx={{ fontSize: '2.5rem' }}>Dashboard</Typography><p className="mt-1 mb-0 text-[#cdd7fb]">{showDate(today())}. Create, assign, check and approve work in every project.</p></div>
            <Button component={Link} to="/tasks/new" variant="contained" color="secondary" size="large">Create task</Button>
          </div>
          <nav aria-label="Create" className="mb-5 flex flex-wrap gap-2">{create.filter(([to]) => hasTab('ADMIN', to!) || to === '/projects/new').map(([to, text]) => <Button key={to} component={Link} to={to} variant="outlined" sx={{ '&&': { bgcolor: '#fff', color: 'primary.main', borderColor: '#fff' }, '&&:hover': { bgcolor: '#e6ebfb' } }}>{text}</Button>)}</nav>
          <Pipeline stages={d.issue} />
        </header>
        <Panel title="Work" columns="grid-cols-5 max-[1200px]:grid-cols-2">
          <Cell to="/projects" icon={<FolderOpen />} name="Projects" value={c.projects} note="active" />
          <Cell to="/registers" icon={<Article />} name="Registers" value={c.registers} note="entries in use" />
          <Cell to="/tasks" icon={<Assignment />} name="Tasks" value={c.tasks} alert={c.overdue > 0} note={c.overdue ? `${c.overdue} overdue, ${c.blocked} blocked` : `open, ${c.blocked} blocked`} />
          {hasTab('ADMIN', '/verify') && <Cell to="/verify" icon={<FactCheck />} name="Entries to verify" value={c.toVerify} note="waiting for verification" />}
          <Cell to="/reviews" icon={<RateReview />} name="Reviews" value={c.reviews} note="open" />
          {hasTab('ADMIN', '/team') && <Cell to="/team" icon={<EditNote />} name="Daily reports" value={`${c.reportsToday} / ${c.staff}`} note="submitted today" />}
          {hasTab('ADMIN', '/weekly') && <Cell to="/weekly" icon={<CalendarViewWeek />} name="Weekly reports" value={showHours(c.hoursWeek)} note="in the last 7 days" />}
          {hasTab('ADMIN', '/hurdles') && <Cell to="/hurdles" icon={<ReportProblem />} name="Hurdles" value={c.hurdles} alert={c.hurdles > 0} note={c.hurdles ? 'need an answer' : 'none open'} />}
          {hasTab('ADMIN', '/transmittals') && <Cell to="/transmittals" icon={<LocalShipping />} name="Transmittals" value={c.transmittals} note="not issued yet" />}
          <Cell to="/inbox" icon={<InboxIcon />} name="Inbox" value={unread} note="unread" />
        </Panel>
        <Panel title="Administration" columns="grid-cols-2">
          <Cell to="/admin/users" icon={<Person />} name="Users" value={c.users} note="active accounts" />
          <Cell to="/admin/members" icon={<Groups />} name="Project members" value={c.members} note="places in projects" />
          {hasTab('ADMIN', '/admin/codes') && <Cell to="/admin/codes" icon={<ListAlt />} name="Code lists" value={c.codes} note="active codes" />}
          {hasTab('ADMIN', '/admin/settings') && <Cell to="/admin/settings" icon={<Settings />} name="Settings" note="numbering, reviews, folders" />}
        </Panel>
        <div className={`grid gap-x-5 max-[1100px]:grid-cols-1 ${reports ? 'grid-cols-3' : ''}`}>
          {reports && <Section title="Hours reported per day">{c.hoursWeek ? <HoursChart days={d.hours} /> : <Empty>No hours were reported in the last 7 days.</Empty>}</Section>}
          <Section title="Tasks by status"><Bars rows={d.tasks} /></Section>
          {reports && <Section title="Daily report missing today">{d.missing.length ? <div className="flex flex-wrap gap-2">{d.missing.map((n) => <span key={n} className="rounded-full bg-paper px-3 py-1">{n}</span>)}</div> : <div className="flex items-center gap-3"><Lottie name="success" size={44} loop={false} /><Typography>Everyone has reported today.</Typography></div>}</Section>}
        </div>
        <Section title="Latest activity">{d.activity.length ? <ul className="m-0 list-none p-0">{d.activity.map((a) => <li key={a._id} className="flex gap-4 border-0 border-t border-solid border-line py-2"><span className="w-32 text-muted">{showTime(a.at)}</span><span className="w-48 font-semibold">{a.userId?.name ?? 'System'}</span><span>{label(a.action)}</span></li>)}</ul> : <Empty>Nothing has happened yet.</Empty>}</Section>
      </>
    )}</Loaded>
  );
}
