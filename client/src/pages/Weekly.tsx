import { useState } from 'react';
import { Box, Button, MenuItem, TextField, Typography } from '@mui/material';
import type { Named, Weekly as Data } from '../api/types';
import { Empty, Loaded } from '../components/Feedback';
import { addDays, showDate, showHours, today } from '../components/format';
import { PageHead, Section } from '../components/Page';
import { DataTable, Num, TextLink } from '../components/Table';
import { useApi, useIsAdmin } from '../hooks/data';

const sections = [['overdue', 'Overdue'], ['ongoing', 'Ongoing'], ['completed', 'Completed'], ['pending', 'Pending']] as const;

export function Weekly({ me }: { me: string }) {
  const [date, setDate] = useState(today());
  const [chosen, setUser] = useState('');
  const people = useApi<Named[]>('/weekly/people').data ?? [];
  // An administrator mostly looks at other people's reports, so the first other person is shown.
  const admin = useIsAdmin();
  const userId = chosen || (admin && people.find((p) => p._id !== me)?._id) || me;
  return (
    <Loaded query={useApi<Data>(`/weekly?date=${date}&userId=${userId}`)}>{(w) => (
      <>
        <PageHead title="Weekly Report" note={`${w.user.name}, ${showDate(w.from)} to ${showDate(w.to)}`}>
          {people.length > 1 && <TextField select label="Person" value={people.some((p) => p._id === userId) ? userId : ''} onChange={(e) => setUser(e.target.value)} sx={{ width: 200 }}>{people.map((p) => <MenuItem key={p._id} value={p._id}>{p.name}</MenuItem>)}</TextField>}
          <Button onClick={() => setDate(addDays(w.from, -7))}>Previous week</Button><Button disabled={w.to >= today()} onClick={() => setDate(addDays(w.from, 7))}>Next week</Button><Button variant="outlined" onClick={() => window.print()}>Print</Button>
        </PageHead>
        <Typography sx={{ mb: 2 }}><strong>{showHours(w.totalHours)}</strong> in {w.daysReported} daily report(s)</Typography>
        {sections.map(([key, title]) => (
          <Section key={key} title={`${title} (${w.sections[key].length})`}>
            {!w.sections[key].length && <Empty>None.</Empty>}
            {w.sections[key].map((t) => (
              <Box key={t._id} sx={{ py: 1.5, borderTop: 1, borderColor: 'divider', breakInside: 'avoid' }}>
                <Box sx={{ display: 'flex', gap: 2 }}><Box sx={{ flex: 1 }}><TextLink to={`/tasks/${t._id}`}>{t.title}</TextLink> <Typography component="span" color="text.secondary">{t.projectId?.code}, deadline {showDate(t.deadline)}{t.latestForecast && t.status !== 'COMPLETED' && `, forecast ${showDate(t.latestForecast)}`}</Typography></Box><strong>{showHours(t.hours)}</strong></Box>
                {t.entries.length > 0 && <DataTable rows={t.entries} rowKey={(e) => e._id} empty="" columns={[{ head: 'Date', width: 120, cell: (e) => showDate(e.date) }, { head: 'Item', width: 190, cell: (e) => e.registerItemId && <Num>{e.registerItemId.number}</Num> }, { head: 'Description', cell: (e) => <>{e.description}{e.hurdle && <Typography variant="body2" color="error.main">Hurdle: {e.hurdle}</Typography>}</> }, { head: 'Hours', width: 80, align: 'right', cell: (e) => showHours(e.hours) }]} />}
              </Box>))}
          </Section>))}
      </>
    )}</Loaded>
  );
}
