import { useEffect, useState, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Landing } from './features/landing/Landing';
import { Login } from './features/auth/Login';
import { ComingSoon } from './routes/ComingSoon';
import { RequireAuth } from './components/RequireAuth';
import { AuthenticatedLayout } from './routes/AuthenticatedLayout';
import { lazyPage } from './routes/lazyPage';
import {
  AccountSettings,
  FilamentDetail,
  InventoryHome,
  PrintersPage,
  ProjectPage,
  ProjectsPage,
  ScanSpool,
  Setup,
} from './routes/pages';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageShell } from './components/PageShell';
import { LoadingSpool } from './components/LoadingSpool';
import { useThemeStore } from './stores/themeStore';
import './index.css';

// Dev-only primitives catalog. The DEV guard is a compile-time constant, so
// production builds drop both the route and this chunk.
const DesignCatalog = import.meta.env.DEV
  ? lazyPage(() => import('./routes/DesignCatalog'), 'DesignCatalog')
  : null;

/** Keyed on the path, so navigating away from a crashed page clears the error. */
function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
}

export function App() {
  const theme = useThemeStore((state) => state.theme);
  const [queryClient] = useState(() => new QueryClient());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <RouteErrorBoundary>
          <Suspense
            fallback={
              <PageShell centered>
                <LoadingSpool message="Loading…" />
              </PageShell>
            }
          >
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Login />} />
              <Route
                path="/setup"
                element={
                  <RequireAuth>
                    <Setup />
                  </RequireAuth>
                }
              />
              <Route element={<AuthenticatedLayout />}>
                <Route path="/inventory" element={<InventoryHome />} />
                <Route path="/inventory/:id" element={<FilamentDetail />} />
                <Route path="/printers" element={<PrintersPage />} />
                <Route path="/projects" element={<ProjectsPage />} />
                <Route path="/projects/:id" element={<ProjectPage />} />
                <Route path="/scan" element={<ScanSpool />} />
                <Route path="/account" element={<AccountSettings />} />
              </Route>
              {DesignCatalog && <Route path="/__design" element={<DesignCatalog />} />}
              <Route path="*" element={<ComingSoon />} />
            </Routes>
          </Suspense>
        </RouteErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
