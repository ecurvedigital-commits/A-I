import { useState, type ReactNode } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputBase, MenuItem, Stack, TextField, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import ContentCopy from '@mui/icons-material/ContentCopy';
import { isHandedIn, shortTokenNo, tokenNumber } from '@pims/shared';
import { api } from '../api/client';
import type { Named, Project, ProjectRef, Task, TokenBase, TokenColumn } from '../api/types';
import { inList } from '../components/CodeList';
import { EditColumns } from '../components/ColumnsDialog';
import { Loaded, useToast } from '../components/Feedback';
import type { Option } from '../components/fields';
import { Num } from '../components/Table';
import { useAction, useApi, useCodes, useMe, useTokenColumns } from '../hooks/data';
import { usePeople } from './Tasks';

type Row = { key: number; values: Record<string, string> };
/** A token as the edit sheet needs it. Its number, project and task cannot change. */
export interface EditableToken extends TokenBase { assignedTo: Named | null; task: { taskNo?: string; title: string; projectId: ProjectRef } }

interface Head { key: string; name: string; width: number; kind: TokenColumn['kind']; list: string; own: boolean }
const WIDTHS: Record<string, number> = { tokenNo: 112, projectId: 110, taskId: 125, domainCode: 100, disciplineCode: 105, deliverableCode: 120, tokenType: 115, title: 170, assignedTo: 135, dueDate: 135, priority: 95 };
const NOTES: Head = { key: 'description', name: 'Notes', width: 160, kind: 'TEXT', list: '', own: false };
/** The columns of the administrator, in their order. */
const headsOf = (columns: TokenColumn[]): Head[] => columns.filter((c) => c.active).map((c) => ({ key: c.key, name: c.name, width: WIDTHS[c.key] ?? 135, kind: c.kind, list: c.list, own: !c.builtIn }));
const START_ROWS = 5;
const MAX_ROWS = 50;
let lastKey = 0;
const newRow = (values: Record<string, string> = {}): Row => ({ key: ++lastKey, values });
const at = (row: Row, field: string) => row.values[field] ?? '';
const isUsed = (row: Row) => Object.values(row.values).some((v) => v.trim());
/** The values of own columns go to the server under "custom". */
const toBody = (heads: Head[], fields: string[], row: Row) => {
  const own = heads.filter((h) => h.own && fields.includes(h.key)).map((h) => [h.key, at(row, h.key)]);
  return { ...Object.fromEntries(fields.filter((f) => !heads.some((h) => h.own && h.key === f)).map((f) => [f, at(row, f)])), ...(own.length ? { custom: Object.fromEntries(own) } : {}) };
};

const grid = {
  borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed',
  '& th, & td': { border: '1px solid #c3cce0', p: 0, height: 38, verticalAlign: 'top' },
  '& th': { backgroundColor: '#e6ebf7', color: 'text.secondary', fontWeight: 600, fontSize: '.92rem', textAlign: 'left', px: 1, verticalAlign: 'middle' },
  '& th.no': { textAlign: 'center', px: 0 },
  '& td:focus-within': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: '-2px' },
  '& td.missing': { backgroundColor: '#fde8e6' },
  '& select, & input[type=date]': { width: '100%', height: 38, border: 0, outline: 0, px: 0.75, font: 'inherit', color: 'inherit', backgroundColor: 'transparent', cursor: 'pointer' },
  '& select:disabled': { cursor: 'default', opacity: 0.7 },
} as const;
const Fixed = ({ children }: { children: ReactNode }) => <Box sx={{ px: 0.75, py: 1, fontSize: '.92rem', overflowWrap: 'anywhere' }}>{children}</Box>;

interface CellProps { 'aria-label': string; 'aria-invalid': boolean }
function Choice({ value, options, onChange, disabled, ...aria }: CellProps & { value: string; options: Option[]; onChange: (value: string) => void; disabled?: boolean }) {
  // A value that is no longer in the list stays visible, so nobody loses it by saving.
  const list = value && !options.some((o) => o.value === value) ? [...options, { value, label: value }] : options;
  return (
    <select {...aria} disabled={disabled} value={value} title={list.find((o) => o.value === value)?.label} onChange={(e) => onChange(e.target.value)}>
      <option value="" />{list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
/** The draftsmen who can get a token of this project. */
function DraftsmanChoice({ projectId, current, ...rest }: CellProps & { projectId: string; current?: Named | null; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const list = usePeople(projectId).draftsmen.map((o) => ({ ...o, label: o.label.replace(/ \([^)]*\)$/, '') }));
  if (current && !list.some((o) => o.value === current._id)) list.push({ value: current._id, label: current.name });
  return <Choice {...rest} options={projectId ? list : []} />;
}
/** The options of a dropdown column. */
function useOptions() {
  const codes = useCodes().filter((c) => c.active);
  return (list: string): Option[] => inList(codes, list).map((c) => ({ value: c.code, label: list === 'DOMAIN' || list === 'DISCIPLINE' ? `${c.code} – ${c.label}` : c.label }));
}
const Text = ({ value, onChange, max, disabled, ...aria }: CellProps & { value: string; disabled?: boolean; onChange: (value: string) => void; max: number }) =>
  <InputBase disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} multiline fullWidth inputProps={{ ...aria, maxLength: max }} sx={{ px: 1, py: 0.9, font: 'inherit' }} />;

/** Copies a row into the next empty row, without the description. */
const copyRow = (list: Row[], row: Row): Row[] => {
  const values = { ...row.values, title: '' };
  const from = list.findIndex((r) => r.key === row.key);
  const free = list.findIndex((r, i) => i > from && !isUsed(r));
  return free >= 0 ? list.map((r, i) => (i === free ? { ...r, values } : r)) : list.length < MAX_ROWS ? [...list, newRow(values)] : list;
};
const RowActions = ({ row, index, only, onCopy, onRemove }: { row: Row; index: number; only: boolean; onCopy: () => void; onRemove: () => void }) => (
  <Stack direction="row" sx={{ justifyContent: 'center', pt: 0.4 }}>
    <IconButton size="small" title="Copy to the next row" aria-label={`Copy row ${index + 1}`} disabled={!isUsed(row)} onClick={onCopy}><ContentCopy fontSize="inherit" /></IconButton>
    <IconButton size="small" title="Remove this row" aria-label={`Remove row ${index + 1}`} disabled={only} onClick={onRemove}><Close fontSize="inherit" /></IconButton>
  </Stack>
);

/** The table itself. The two sheets below decide what is in the special cells. */
function Grid({ rows, heads, checked, isMissing, isLocked, set, number, special, actions }: {
  rows: Row[]; heads: Head[]; checked: boolean; isMissing: (row: Row, field: string) => boolean; isLocked?: (row: Row, field: string) => boolean; set: (key: number, field: string, value: string) => void;
  number: (row: Row) => string | undefined; special: (row: Row, field: 'projectId' | 'taskId' | 'assignedTo', aria: CellProps) => ReactNode; actions?: (row: Row, index: number) => ReactNode;
}) {
  const options = useOptions();
  const cell = (row: Row, { key, kind, list }: Head, aria: CellProps) => {
    const props = { ...aria, disabled: isLocked?.(row, key), value: at(row, key), onChange: (value: string) => set(row.key, key, value) };
    if (key === 'tokenNo') return <Fixed><Num>{shortTokenNo(number(row) ?? '')}</Num></Fixed>;
    if (key === 'projectId' || key === 'taskId' || key === 'assignedTo') return special(row, key, aria);
    if (kind === 'LIST') return <Choice {...props} options={options(list)} />;
    if (kind === 'DATE') return <input {...props} type="date" onChange={(e) => props.onChange(e.target.value)} />;
    return <Text {...props} max={key === 'description' ? 2000 : 1000} />;
  };
  if (!heads.some((h) => h.key !== 'tokenNo')) return <Alert severity="info">Every column to fill in was deleted. The administrator can bring them back with "Edit columns".</Alert>;
  const width = heads.reduce((sum, h) => sum + h.width, 32 + (actions ? 68 : 0));
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Box component="table" sx={{ ...grid, minWidth: width }}>
        <colgroup><col style={{ width: 32 }} />{heads.map((h) => <col key={h.key} style={{ width: h.width }} />)}{actions && <col style={{ width: 68 }} />}</colgroup>
        <thead><tr><th className="no" aria-label="Row" />{heads.map((h) => <th key={h.key} scope="col">{h.name}</th>)}{actions && <th aria-label="Row actions" />}</tr></thead>
        <tbody>{rows.map((row, i) => (
          <tr key={row.key}>
            <th className="no" scope="row">{i + 1}</th>
            {heads.map((h) => {
              const missing = checked && isMissing(row, h.key);
              return <td key={h.key} className={missing ? 'missing' : undefined}>{cell(row, h, { 'aria-label': `${h.name}, row ${i + 1}`, 'aria-invalid': missing })}</td>;
            })}
            {actions && <td>{actions(row, i)}</td>}
          </tr>))}</tbody>
      </Box>
    </Box>
  );
}
function SheetDialog({ title, note, children, onClose, action }: { title: string; note: string; children: ReactNode; onClose: () => void; action?: ReactNode }) {
  return (
    <Dialog open fullWidth maxWidth="xl" aria-labelledby="token-sheet">
      <Stack direction="row" sx={{ alignItems: 'center', pr: 2 }}><DialogTitle id="token-sheet" sx={{ flex: 1 }}>{title}<Typography color="text.secondary">{note}</Typography></DialogTitle><EditColumns /></Stack>
      <DialogContent sx={{ px: 2 }}>{children}</DialogContent>
      <DialogActions><Button onClick={onClose}>Go back</Button>{action}</DialogActions>
    </Dialog>
  );
}

// --- New tokens ---
/** An Excel-like sheet: every filled row becomes a token. The work of a draftsman goes straight to approval; an Architect or administrator assigns work. */
export function TokenSheet({ task, onClose }: { task?: Task; onClose: () => void }) {
  const leads = useMe().data!.user.role !== 'DRAFTSMAN';
  const tasks = useApi<Task[]>(task ? null : leads ? '/tasks' : '/tasks/mine');
  const projects = useApi<Project[]>('/projects');
  const columns = useTokenColumns();
  return (
    <Loaded query={projects}>{(all) => {
      if (!columns || (!task && !tasks.data)) return null;
      const active = new Set(all.filter((p) => p.status === 'ACTIVE').map((p) => p._id));
      const open = (task ? [task] : tasks.data!.filter((t) => t.status !== 'COMPLETED')).filter((t) => active.has(t.projectId._id));
      return <NewTokens columns={columns} tasks={open} leads={leads} onClose={onClose} />;
    }}</Loaded>
  );
}
function NewTokens({ columns, tasks, leads, onClose }: { columns: TokenColumn[]; tasks: Task[]; leads: boolean; onClose: () => void }) {
  const [rows, setRows] = useState(() => Array.from({ length: START_ROWS }, () => newRow()));
  const toast = useToast();
  const serials = useApi<Record<string, number>>('/tokens/next-serials').data;
  const [checked, setChecked] = useState(false);
  const medium = useOptions()('TOKEN_PRIORITY').some((o) => o.value === 'MEDIUM') ? 'MEDIUM' : '';
  const [topPlace, setTopPlace] = useState('');
  const [topPerson, setTopPerson] = useState('');
  const has = (key: string) => columns.some((c) => c.key === key && c.active);
  const nameOf = (key: string) => columns.find((c) => c.key === key)?.name;
  /** A task needs both columns to be chosen in two steps. With one of them, the project is chosen together with its task; with none, above the sheet. Draftsmen never see the Task column. */
  const taskHead = leads && has('taskId');
  const joined = !(taskHead && has('projectId'));
  const placeAbove = !taskHead && !has('projectId');
  const personAbove = leads && !has('assignedTo');
  const heads = headsOf(columns).filter((h) => (leads || h.key !== 'assignedTo') && (taskHead || h.key !== 'taskId'));
  const required = heads.map((h) => h.key).filter((k) => ['projectId', 'taskId', 'tokenType', 'title', 'assignedTo', 'dueDate'].includes(k));
  const projects: Option[] = [...new Map(tasks.map((t) => [t.projectId._id, { value: t.projectId._id, label: `${t.projectId.code} ${t.projectId.name}` }])).values()];
  /** The name of the work is added only where a project has more than one. */
  const places: Option[] = tasks.map((t) => {
    const project = `${t.projectId.code} ${t.projectId.name}`;
    return { value: t._id, label: tasks.filter((x) => x.projectId._id === t.projectId._id).length > 1 ? `${project} – ${t.title}` : project };
  });
  const tasksOf = (projectId: string): Option[] => tasks.filter((t) => t.projectId._id === projectId).map((t) => ({ value: t._id, label: `${t.taskNo ?? ''} ${t.title}`.trim() }));

  /** Where there is only one project, task or draftsman to choose, a row that is in use has it already. The priority starts as Medium, if the list has it. */
  const filled = (row: Row): Row => {
    if (!isUsed(row)) return row;
    const above = placeAbove && tasks.find((t) => t._id === topPlace);
    const projectId = (above && above.projectId._id) || at(row, 'projectId') || (projects.length === 1 ? projects[0].value : '');
    const own = tasksOf(projectId);
    const taskId = (above && above._id) || at(row, 'taskId') || (own.length === 1 ? own[0].value : '');
    const team = (leads && tasks.find((t) => t._id === taskId)?.draftsmanIds) || [];
    const priority = at(row, 'priority') || (heads.some((h) => h.key === 'priority') ? medium : '');
    return { ...row, values: { ...row.values, priority, projectId, taskId, assignedTo: (personAbove && topPerson) || at(row, 'assignedTo') || (team.length === 1 ? team[0]._id : '') } };
  };
  const shown = rows.map(filled);
  const used = shown.filter(isUsed);
  /** The number a row will get: the rows of one task count on from its last token. */
  const numbers = new Map<number, string>();
  const count: Record<string, number> = {};
  for (const row of used) {
    const taskId = at(row, 'taskId');
    const taskNo = tasks.find((t) => t._id === taskId)?.taskNo;
    if (!taskNo || !serials?.[taskId]) continue;
    count[taskId] = (count[taskId] ?? 0) + 1;
    numbers.set(row.key, tokenNumber(taskNo, serials[taskId] + count[taskId] - 1));
  }
  const isMissing = (row: Row, field: string) => isUsed(row) && required.includes(field) && !at(row, field === 'projectId' && joined ? 'taskId' : field).trim();
  const noPlace = placeAbove && used.some((r) => !at(r, 'taskId'));
  const noPerson = personAbove && used.some((r) => !at(r, 'assignedTo'));
  const incomplete = noPlace || noPerson || used.some((r) => required.some((f) => isMissing(r, f)));
  const people = usePeople((used[0] && at(used[0], 'projectId')) || tasks.find((t) => t._id === topPlace)?.projectId._id || (tasks[0]?.projectId._id ?? '')).draftsmen;
  const above = (label: string, value: string, options: Option[], change: (value: string) => void, missing: boolean) => (
    <TextField select label={label} value={options.some((o) => o.value === value) ? value : ''} onChange={(e) => change(e.target.value)} error={checked && missing} helperText={checked && missing ? 'Choose one' : undefined} sx={{ width: 300 }}>
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
  const set = (key: number, field: string, value: string) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, values: { ...r.values, [field]: value, ...(field === 'projectId' ? { taskId: '', assignedTo: '' } : {}) } } : r)));
  const setPlace = (key: number, taskId: string) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, values: { ...r.values, taskId, projectId: tasks.find((t) => t._id === taskId)?.projectId._id ?? '', assignedTo: '' } } : r)));
  const fields = ['taskId', ...(personAbove ? ['assignedTo'] : []), ...heads.map((h) => h.key).filter((k) => !['tokenNo', 'projectId', 'taskId'].includes(k))];
  const save = useAction(() => api.post<{ tokenNo: string }[]>('/tokens/sheet', { rows: used.map((r) => toBody(heads, fields, r)) }), undefined, (made) => {
    toast(`${leads ? 'Assigned' : 'Sent for approval'}: ${made.length > 3 ? `${made.length} tokens` : made.map((t) => shortTokenNo(t.tokenNo)).join(', ')}`, 'success');
    onClose();
  });
  const send = () => { setChecked(true); if (used.length && !incomplete) save.mutate(); };
  const n = used.length > 1 ? `${used.length} ` : '';
  return (
    <SheetDialog title="Create tokens" note="Each row is one token. Fill in as many rows as you need; empty rows are left out." onClose={onClose}
      action={tasks.length > 0 && <Button variant="contained" loading={save.isPending} onClick={send}>{leads ? `Assign ${n}${used.length > 1 ? 'tokens' : 'token'}` : `Send ${n}for approval`}</Button>}>
      {!tasks.length ? <Alert severity="info">{leads ? 'There are no open tasks in your active projects. Create a task first.' : 'You have no open work in a project. An Architect must assign some to you first.'}</Alert> : (
        <>
          {((placeAbove && places.length > 1) || personAbove) && <Stack direction="row" sx={{ gap: 1.5, pt: 1, pb: 2, flexWrap: 'wrap' }}>
            {placeAbove && places.length > 1 && above(nameOf('projectId') ?? 'Project', topPlace, places, (v) => { setTopPlace(v); setTopPerson(''); }, noPlace)}
            {personAbove && above(nameOf('assignedTo') ?? 'Assigned to', topPerson, people, setTopPerson, noPerson)}
          </Stack>}
          <Grid rows={shown} heads={heads} checked={checked} isMissing={isMissing} set={set} number={(r) => numbers.get(r.key)}
            special={(row, field, aria) => {
              const change = (value: string) => set(row.key, field, value);
              if (field === 'assignedTo') return <DraftsmanChoice {...aria} projectId={at(row, 'projectId')} value={at(row, 'assignedTo')} onChange={change} />;
              if (joined) return <Choice {...aria} value={at(row, 'taskId')} options={places} onChange={(v) => setPlace(row.key, v)} />;
              return <Choice {...aria} value={at(row, field)} options={field === 'projectId' ? projects : tasksOf(at(row, 'projectId'))} onChange={change} />;
            }}
            actions={(row, i) => <RowActions row={row} index={i} only={rows.length === 1} onCopy={() => setRows((list) => copyRow(list, row))} onRemove={() => setRows(rows.filter((x) => x.key !== row.key))} />} />
          <Button sx={{ mt: 1.5 }} disabled={rows.length >= MAX_ROWS} onClick={() => setRows([...rows, newRow()])}>+ Add row</Button>
          {checked && !used.length && <Alert severity="error" sx={{ mt: 1 }}>Fill in at least one row.</Alert>}
          {checked && incomplete && <Alert severity="error" sx={{ mt: 1 }}>Fill in the red fields first.</Alert>}
        </>
      )}
    </SheetDialog>
  );
}

// --- Tokens of a new task ---
const PERSON: Head = { key: 'assignedTo', name: 'Assigned to', width: WIDTHS.assignedTo, kind: 'FIXED', list: '', own: false };
/** The same sheet inside the Create task form. The project and task are known there, and the numbers are given when the task is saved. */
export function useTaskSheet(projectId: string, draftsmanIds: string[]) {
  const [rows, setRows] = useState(() => [newRow()]);
  const [checked, setChecked] = useState(false);
  const columns = useTokenColumns();
  const medium = useOptions()('TOKEN_PRIORITY').some((o) => o.value === 'MEDIUM') ? 'MEDIUM' : '';
  const listed = headsOf(columns ?? []).filter((h) => !['tokenNo', 'projectId', 'taskId'].includes(h.key));
  // Every token needs a person, also when that column was deleted.
  const heads = listed.some((h) => h.key === 'assignedTo') ? listed : [...listed, PERSON];
  const shown = rows.map((row) => (!isUsed(row) ? row : { ...row, values: {
    ...row.values, priority: at(row, 'priority') || (heads.some((h) => h.key === 'priority') ? medium : ''), assignedTo: at(row, 'assignedTo') || (draftsmanIds.length === 1 ? draftsmanIds[0] : ''),
  } }));
  const used = shown.filter(isUsed);
  const isMissing = (row: Row, field: string) => isUsed(row) && ['tokenType', 'title', 'assignedTo', 'dueDate'].includes(field) && !at(row, field).trim();
  const incomplete = used.some((r) => heads.some((h) => isMissing(r, h.key)));
  const set = (key: number, field: string, value: string) => setRows((list) => list.map((r) => (r.key === key ? { ...r, values: { ...r.values, [field]: value } } : r)));
  return {
    full: rows.length >= MAX_ROWS,
    add: () => setRows((list) => [...list, newRow()]),
    /** The filled rows for the server, or null when something is missing. The missing cells then turn red. */
    collect: () => { setChecked(true); return incomplete ? null : used.map((r) => toBody(heads, heads.map((h) => h.key), r)); },
    sheet: columns && (
      <>
        <Grid rows={shown} heads={heads} checked={checked} isMissing={isMissing} set={set} number={() => undefined}
          special={(row, field, aria) => <DraftsmanChoice {...aria} projectId={projectId} value={at(row, field)} onChange={(v) => set(row.key, field, v)} />}
          actions={(row, i) => <RowActions row={row} index={i} only={rows.length === 1} onCopy={() => setRows((list) => copyRow(list, row))} onRemove={() => setRows((list) => list.filter((x) => x.key !== row.key))} />} />
        {checked && incomplete && <Alert severity="error" sx={{ mt: 1 }}>Fill in the red fields first.</Alert>}
      </>
    ),
  };
}

// --- Existing tokens ---
/** The same sheet with tokens that exist already. Only the values that were changed are saved. */
export function EditTokens({ tokens, onClose }: { tokens: EditableToken[]; onClose: () => void }) {
  // Kept as it was when the sheet was opened, so a refresh in the background does not undo typing.
  const [start] = useState(() => tokens.map((t) => ({ token: t, row: newRow({
    ...t.custom, projectId: t.task.projectId._id, domainCode: t.domainCode ?? '', disciplineCode: t.disciplineCode ?? '', deliverableCode: t.deliverableCode ?? '', tokenType: t.tokenType ?? '',
    title: t.title, description: t.description, assignedTo: t.assignedTo?._id ?? '', dueDate: t.dueDate ?? '', priority: t.priority ?? '',
  }) })));
  const [rows, setRows] = useState<Row[]>(() => start.map((s) => s.row));
  const [checked, setChecked] = useState(false);
  const columns = useTokenColumns() ?? [];
  const leads = useMe().data!.user.role !== 'DRAFTSMAN';
  const heads = headsOf(columns).filter((h) => leads || (h.key !== 'taskId' && h.key !== 'assignedTo')).flatMap((h) => (h.key === 'title' && start.some((s) => at(s.row, 'description')) ? [h, NOTES] : [h]));
  const of = (row: Row) => start.find((s) => s.row.key === row.key)!;
  /** What came with the work stays as it was given to the draftsman. */
  const isLocked = (row: Row, field: string) => !leads && !of(row).token.own && ['title', 'description', 'dueDate', 'priority'].includes(field) && Boolean(at(of(row).row, field));
  const changes = (row: Row) => heads.map((h) => h.key).filter((f) => f !== 'projectId' && f !== 'taskId' && at(row, f) !== at(of(row).row, f));
  const changed = rows.filter((r) => changes(r).length);
  const isMissing = (row: Row, field: string) => (field === 'title' || (field === 'assignedTo' && Boolean(at(of(row).row, 'assignedTo')))) && !at(row, field).trim();
  const incomplete = changed.some((r) => isMissing(r, 'title') || isMissing(r, 'assignedTo'));
  const set = (key: number, field: string, value: string) => setRows((list) => list.map((r) => (r.key === key ? { ...r, values: { ...r.values, [field]: value } } : r)));
  const save = useAction(() => api.put('/tokens/sheet', { rows: changed.map((r) => ({ id: of(r).token._id, ...toBody(heads, changes(r), r) })) }), 'Tokens saved', onClose);
  const send = () => { setChecked(true); if (!changed.length) onClose(); else if (!incomplete) save.mutate(); };
  return (
    <SheetDialog title={tokens.length === 1 ? `Edit ${shortTokenNo(tokens[0].tokenNo)}` : 'Edit tokens'} note={leads ? 'The status does not change. The person can only be changed until the work is submitted.' : 'You can change this until it is approved. Grey fields were given with the work.'} onClose={onClose}
      action={<Button variant="contained" loading={save.isPending} onClick={send}>Save</Button>}>
      <Grid rows={rows} heads={heads} checked={checked} isMissing={isMissing} isLocked={isLocked} number={(r) => of(r).token.tokenNo} set={set}
        special={(row, field, aria) => {
          const { token } = of(row);
          if (field === 'projectId') return <Fixed>{token.task.projectId.code}</Fixed>;
          if (field === 'taskId') return <Fixed>{token.task.title}</Fixed>;
          return <DraftsmanChoice {...aria} projectId={at(row, 'projectId')} current={token.assignedTo} value={at(row, 'assignedTo')} disabled={isHandedIn(token.status)} onChange={(v) => set(row.key, 'assignedTo', v)} />;
        }} />
      {checked && incomplete && <Alert severity="error" sx={{ mt: 1 }}>Fill in the red cells first.</Alert>}
    </SheetDialog>
  );
}
