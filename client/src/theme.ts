import { alpha, createTheme } from '@mui/material';

/*
 * Colours from the drawing office: blueprint blue, yellow trace paper, and red ink for corrections.
 * Bahnschrift is the DIN lettering used on engineering drawings. It is part of Windows, so nothing is loaded from the internet.
 */
export const colours = { blueprint: '#2743a6', deep: '#182a6e', ink: '#141b38', muted: '#55607f', line: '#d3daec', paper: '#eef1f9', trace: '#f6cf4a', redline: '#c22f26' };
export const headingFont = 'Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif';

const chip = (main: string) => ({ backgroundColor: alpha(main, 0.11), color: main, border: 0 });
const status = { info: '#1b62b5', warning: '#8a5200', success: '#1f6b45', error: colours.redline };
export const theme = createTheme({
  palette: {
    primary: { main: colours.blueprint, dark: colours.deep }, secondary: { main: colours.trace, dark: '#e8bb25', contrastText: colours.ink },
    info: { main: status.info }, warning: { main: status.warning }, success: { main: status.success }, error: { main: status.error },
    background: { default: colours.paper, paper: '#ffffff' }, text: { primary: colours.ink, secondary: colours.muted }, divider: colours.line,
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: '"Segoe UI", Tahoma, Arial, sans-serif', fontSize: 14.5, button: { textTransform: 'none', fontWeight: 600 },
    h1: { fontFamily: headingFont, fontSize: '2rem', fontWeight: 600, lineHeight: 1.15 }, h2: { fontFamily: headingFont, fontSize: '1.22rem', fontWeight: 600 }, h6: { fontFamily: headingFont, fontWeight: 600 },
  },
  components: {
    MuiTextField: { defaultProps: { size: 'small' } }, MuiAutocomplete: { defaultProps: { size: 'small' } },
    MuiButton: { defaultProps: { disableElevation: true, className: 'bubble' }, styleOverrides: { root: { borderRadius: 999, paddingInline: 18 }, sizeSmall: { paddingInline: 13 } } },
    MuiOutlinedInput: { styleOverrides: { root: { backgroundColor: '#fff' } } }, MuiDialog: { styleOverrides: { paper: { borderRadius: 18 } } },
    MuiChip: { styleOverrides: { root: { fontWeight: 600 }, outlined: { ...chip(colours.muted), '&.MuiChip-colorPrimary': chip(colours.blueprint), '&.MuiChip-colorInfo': chip(status.info), '&.MuiChip-colorWarning': chip(status.warning), '&.MuiChip-colorSuccess': chip(status.success), '&.MuiChip-colorError': chip(status.error) } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontSize: '1rem', fontWeight: 600 } } }, MuiTabs: { styleOverrides: { indicator: { height: 3, borderRadius: 3 } } },
    MuiTableCell: { styleOverrides: { root: { padding: '11px 14px', verticalAlign: 'middle', borderColor: colours.line }, head: { fontWeight: 600, color: colours.muted, whiteSpace: 'nowrap', backgroundColor: '#f4f6fc', borderBottom: 0, '&:first-of-type': { borderRadius: '8px 0 0 8px' }, '&:last-of-type': { borderRadius: '0 8px 8px 0' } } } },
    MuiTableRow: { styleOverrides: { root: { '&:last-child td': { borderBottom: 0 }, '&.MuiTableRow-hover:hover': { backgroundColor: '#f7f9ff' } } } },
    MuiCssBaseline: { styleOverrides: { '@media print': { '.no-print': { display: 'none !important' }, body: { background: '#fff' } } } },
  },
});
