import { createRoot } from 'react-dom/client';
import './styles.css';
import { CssBaseline, StyledEngineProvider, ThemeProvider } from '@mui/material';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
import { retryOffline } from './api/client';
import { App } from './App';
import { ToastProvider } from './components/Feedback';
import { theme } from './theme';

const client = new QueryClient({
  defaultOptions: { queries: { refetchInterval: 30_000, staleTime: 5_000, retry: retryOffline, retryDelay: 1_500 } },
});
createRoot(document.getElementById('root')!).render(
  <StyledEngineProvider injectFirst><ThemeProvider theme={theme}><CssBaseline /><QueryClientProvider client={client}><ToastProvider><BrowserRouter><App /></BrowserRouter></ToastProvider></QueryClientProvider></ThemeProvider></StyledEngineProvider>,
);
