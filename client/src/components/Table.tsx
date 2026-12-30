import { useState, type ReactNode } from 'react';
import { alpha, Link as MuiLink, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Box } from '@mui/material';
import { Link } from 'react-router';
import { headingFont } from '../theme';
import { Empty } from './Feedback';

export interface Column<T> { /** Needed only when two columns can have the same head. */ id?: string; head: string; cell: (row: T) => ReactNode; width?: number | string; align?: 'right' }
interface Props<T> { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; empty: string; search?: (row: T) => string; /** Shows each row as a separate card with this colour at its left edge. */ rowColour?: (row: T) => string; /** Shows lines around every cell, like a spreadsheet. */ grid?: boolean }

const card = (colour: string) => ({
  '& td, &:last-child td': { borderTop: 1, borderBottom: 1, borderColor: alpha(colour, 0.35), backgroundColor: alpha(colour, 0.05) },
  '& td:first-of-type': { borderLeft: `6px solid ${colour}`, borderRadius: '10px 0 0 10px' },
  '& td:last-of-type': { borderRight: `1px solid ${alpha(colour, 0.35)}`, borderRadius: '0 10px 10px 0' },
  '&:hover td': { backgroundColor: alpha(colour, 0.11) },
});

export function DataTable<T>({ rows, columns, rowKey, empty, search, rowColour, grid }: Props<T>) {
  const [text, setText] = useState('');
  const shown = search && text ? rows.filter((r) => search(r).toLowerCase().includes(text.toLowerCase())) : rows;
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <>
      {search && rows.length > 8 && <Box sx={{ mb: 1 }}><TextField label="Search" value={text} onChange={(e) => setText(e.target.value)} sx={{ width: 320 }} /></Box>}
      <TableContainer>
        <Table sx={grid ? { '& th, & td, & tr:last-child td': { border: '1px solid #c3cce0', borderRadius: '0 !important', p: 0.9, fontSize: '.9rem' }, '& th': { backgroundColor: '#e6ebf7' } } : rowColour && { borderCollapse: 'separate', borderSpacing: '0 10px' }}>
          <TableHead><TableRow>{columns.map((c) => <TableCell key={c.id ?? c.head} align={c.align} sx={{ width: c.width }}>{c.head}</TableCell>)}</TableRow></TableHead>
          <TableBody>
            {shown.map((row) => <TableRow key={rowKey(row)} hover sx={rowColour && card(rowColour(row))}>{columns.map((c) => <TableCell key={c.id ?? c.head} align={c.align}>{c.cell(row)}</TableCell>)}</TableRow>)}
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
