import { lazy, Suspense, useEffect } from 'react';
import { Box, CircularProgress } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { Route, Routes } from 'react-router';
import { ApiError, setCsrfToken } from './api/client';
import type { Me } from './api/types';
import { Empty, Loaded } from './components/Feedback';
import { useMe } from './hooks/data';
import { MainLayout } from './layouts/MainLayout';
import { ChangePassword, Login } from './pages/Login';
import { AdminCodes, AdminMembers, AdminSettings, AdminUsers } from './pages/admin';
import { Dashboard } from './pages/admin/Dashboard';
import { DailyReport } from './pages/DailyReport';
import { AllRegisters, Hurdles, Inbox, TeamReport, VerifyQueue } from './pages/Queues';
import { ItemDetail } from './pages/ItemDetail';
import { MyWork } from './pages/MyWork';
import { NewProject } from './pages/NewProject';
import { ProjectDetail, Projects } from './pages/Projects';
import { Reviews } from './pages/Reviews';
import { NewTask, TaskDetail, TaskList } from './pages/Tasks';
import { TokensPage } from './pages/Tokens';
import { TransmittalDetail, Transmittals } from './pages/Transmittals';
import { Weekly } from './pages/Weekly';

const ReviewPage = lazy(() => import('./pages/ReviewPage'));

export function App() {
  const me = useMe();
  const client = useQueryClient();
  if (me.data) setCsrfToken(me.data.csrfToken);

  useEffect(() => {
    // When a session ends, forget everything that was loaded for the previous person.
    const out = () => { client.removeQueries({ predicate: (q) => q.queryKey[0] !== '/auth/me' }); void client.resetQueries({ queryKey: ['/auth/me'] }); };
    window.addEventListener('pims-logged-out', out);
    return () => window.removeEventListener('pims-logged-out', out);
  }, [client]);
  const loggedIn = (data: Me) => { setCsrfToken(data.csrfToken); client.removeQueries({ predicate: (q) => q.queryKey[0] !== '/auth/me' }); client.setQueryData(['/auth/me'], data); };

  if (me.isPending) return <Box sx={{ p: 10, textAlign: 'center' }}><CircularProgress aria-label="Loading" /></Box>;
  if (me.error instanceof ApiError && me.error.status === 401) return <Login onDone={loggedIn} />;
  if (!me.data) return <Box sx={{ p: 6 }}><Loaded query={me}>{() => null}</Loaded></Box>;
  if (me.data.mustChangePassword) return <ChangePassword onDone={loggedIn} />;

  const { user } = me.data;
  const missing = <Empty>This page does not exist.</Empty>;
  const details = <><Route path="/projects/:id" element={<ProjectDetail />} /><Route path="/items/:id" element={<ItemDetail />} /><Route path="/tasks" element={<TaskList />} /><Route path="/tasks/:id" element={<TaskDetail />} /><Route path="/tokens" element={<TokensPage />} /><Route path="/reviews/:id" element={<ReviewPage />} /></>;
  const overview = <><Route path="/projects/new" element={<NewProject />} /><Route path="/registers" element={<AllRegisters />} /><Route path="/tasks/new" element={<NewTask />} /><Route path="/verify" element={<VerifyQueue />} /><Route path="/hurdles" element={<Hurdles />} />
    <Route path="/team" element={<TeamReport />} /><Route path="/transmittals" element={<Transmittals />} /><Route path="/transmittals/:id" element={<TransmittalDetail />} /></>;
  if (user.role === 'ADMIN') {
    return (
      <MainLayout user={user}><Suspense fallback={<CircularProgress aria-label="Loading" />}><Routes>
        <Route path="/" element={<Dashboard />} />{overview}{details}<Route path="/weekly" element={<Weekly me={user.id} />} />
        <Route path="/projects" element={<Projects senior />} /><Route path="/reviews" element={<Reviews />} />
        <Route path="/my-work" element={<MyWork senior />} /><Route path="/daily-report" element={<DailyReport />} />
        <Route path="/admin/users" element={<AdminUsers />} /><Route path="/admin/codes" element={<AdminCodes />} />
        <Route path="/admin/members" element={<AdminMembers />} /><Route path="/admin/settings" element={<AdminSettings />} />
        <Route path="/inbox" element={<Inbox />} /><Route path="/password" element={<ChangePassword onDone={loggedIn} own />} />
        <Route path="*" element={missing} />
      </Routes></Suspense></MainLayout>
    );
  }
  const architect = user.role === 'ARCHITECT';
  return (
    <MainLayout user={user}>
      <Suspense fallback={<CircularProgress aria-label="Loading" />}><Routes>
        <Route path="/" element={<MyWork senior={architect} />} />
        <Route path="/projects" element={<Projects senior={architect} />} />{details}
        <Route path="/daily-report" element={<DailyReport />} /><Route path="/weekly" element={<Weekly me={user.id} />} />
        <Route path="/reviews" element={<Reviews />} />
        <Route path="/inbox" element={<Inbox />} /><Route path="/password" element={<ChangePassword onDone={loggedIn} own />} />
        {architect && overview}
        <Route path="*" element={missing} />
      </Routes></Suspense>
    </MainLayout>
  );
}
