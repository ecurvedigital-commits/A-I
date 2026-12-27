import { useState, type ReactNode } from 'react';
import { Link as MuiLink, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Box } from '@mui/material';
import { Link } from 'react-router';
import { headingFont } from '../theme';
import { Empty } from './Feedback';

export interface Column<T> { head: string; cell: (row: T) => ReactNode; width?: number | string; align?: 'right' }
interface Props<T> { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; empty: string; search?: (row: T) => string }

export function DataTable<T>({ rows, columns, rowKey, empty, search }: Props<T>) {
  const [text, setText] = useState('');
  const shown = search && text ? rows.filter((r) => search(r).toLowerCase().includes(text.toLowerCase())) : rows;
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <>
      {search && rows.length > 8 && <Box sx={{ mb: 1 }}><TextField label="Search" value={text} onChange={(e) => setText(e.target.value)} sx={{ width: 320 }} /></Box>}
      <TableContainer>
        <Table>
          <TableHead><TableRow>{columns.map((c) => <TableCell key={c.head} align={c.align} sx={{ width: c.width }}>{c.head}</TableCell>)}</TableRow></TableHead>
          <TableBody>
            {shown.map((row) => <TableRow key={rowKey(row)} hover>{columns.map((c) => <TableCell key={c.head} align={c.align}>{c.cell(row)}</TableCell>)}</TableRow>)}
          </TableBody>
        </Table>
      </TableContainer>
      {!shown.length && <Empty>Nothing matches your search.</Empty>}
    </>
  );
}
export const TextLink = ({ to, children }: { to: string; children: ReactNode }) => <MuiLink component={Link} to={to} underline="hover" sx={{ fontWeight: 600 }}>{children}</MuiLink>;
/** Register numbers use the drawing lettering. */
export const Num = ({ children }: { children: ReactNode }) => <span style={{ fontFamily: headingFont, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{children}</span>;
