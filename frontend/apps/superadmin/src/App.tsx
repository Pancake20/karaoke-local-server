import { useEffect, useState } from 'react';
import { ApiError, errorMessage } from '@karaoke/api-client';
import type { CloudSession } from '@karaoke/api-client';
import { APP_BASE_PATHS, APP_NAME } from '@karaoke/shared';
import {
  Alert,
  AppShell,
  AuditLogIcon,
  Button,
  DashboardIcon,
  LicenseIcon,
  LoadingState,
  PlansIcon,
  ReceiptIcon,
  RouterProvider,
  SiteIcon,
  SubscriptionIcon,
  TelemetryIcon,
  TenantsIcon,
  ToastProvider,
  useRouter,
} from '@karaoke/ui';
import type { NavItem } from '@karaoke/ui';
import { api, applySession, tokenStore } from './api';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { TenantsPage } from './pages/TenantsPage';
import { PlansPage } from './pages/PlansPage';
import { SitesPage } from './pages/SitesPage';
import { SubscriptionsPage } from './pages/SubscriptionsPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { LicensesPage } from './pages/LicensesPage';
import { TelemetryPage } from './pages/TelemetryPage';
import { AuditLogsPage } from './pages/AuditLogsPage';

const NAV: NavItem[] = [
  { href: '/', label: 'Ringkasan', icon: <DashboardIcon /> },
  { href: '/tenants', label: 'Tenant', icon: <TenantsIcon /> },
  { href: '/plans', label: 'Paket', icon: <PlansIcon /> },
  { href: '/sites', label: 'Site', icon: <SiteIcon /> },
  { href: '/subscriptions', label: 'Langganan', icon: <SubscriptionIcon /> },
  { href: '/invoices', label: 'Invoice', icon: <ReceiptIcon /> },
  { href: '/licenses', label: 'Lisensi', icon: <LicenseIcon /> },
  { href: '/telemetry', label: 'Telemetri', icon: <TelemetryIcon /> },
  { href: '/audit-logs', label: 'Audit Log', icon: <AuditLogIcon /> },
];

export function App() {
  return (
    <ToastProvider>
      <SuperadminApp />
    </ToastProvider>
  );
}

function SuperadminApp() {
  const [session, setSession] = useState<CloudSession | null>(() => tokenStore.getCloudSession());
  const [checking, setChecking] = useState(() => Boolean(tokenStore.getCloudSession()));
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    const saved = tokenStore.getCloudSession();
    if (!saved) {
      setChecking(false);
      return;
    }
    api.setToken(saved.token);
    let cancelled = false;
    api
      .me()
      .then((user) => {
        if (cancelled) return;
        const verified: CloudSession = { token: saved.token, user };
        applySession(verified);
        setSession(verified);
        setChecking(false);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        if (caught instanceof ApiError && (caught.isUnauthenticated || caught.isForbidden)) {
          tokenStore.clearCloudSession();
          applySession(null);
          setSession(null);
        } else {
          applySession(saved);
          setSession(saved);
          setBootError(errorMessage(caught));
        }
        setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLoggedIn = (next: CloudSession) => {
    tokenStore.setCloudSession(next);
    applySession(next);
    setBootError(null);
    setSession(next);
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Token may already be invalid on the server; still clear locally.
    }
    tokenStore.clearCloudSession();
    applySession(null);
    setSession(null);
  };

  if (checking) {
    return (
      <div className="kk-login-page">
        <LoadingState label="Memeriksa sesi…" />
      </div>
    );
  }

  if (!session) {
    return (
      <div>
        {bootError ? (
          <div style={{ maxWidth: '28rem', margin: '1rem auto 0' }}>
            <Alert tone="warning" title="Pemeriksaan sesi gagal">
              {bootError}
            </Alert>
          </div>
        ) : null}
        <LoginPage onLoggedIn={handleLoggedIn} />
      </div>
    );
  }

  return (
    <RouterProvider basePath={APP_BASE_PATHS.superadmin}>
      <AdminShell user={session.user} onLogout={() => void handleLogout()} />
    </RouterProvider>
  );
}

function AdminShell({
  user,
  onLogout,
}: {
  user: CloudSession['user'];
  onLogout: () => void;
}) {
  const router = useRouter();

  return (
    <AppShell
      brand={APP_NAME}
      brandSubtitle="Portal Superadmin"
      nav={NAV}
      activePath={router.path}
      onNavigate={(href) => router.navigate(href)}
      basePath={APP_BASE_PATHS.superadmin}
      user={{ name: user.name, roleLabel: 'Superadmin' }}
      onLogout={onLogout}
      footer={<div className="kk-muted" style={{ fontSize: '0.75rem', marginTop: '0.75rem' }}>API Contract v1.0.0</div>}
    >
      <RouteContent path={router.path} onNavigate={router.navigate} />
    </AppShell>
  );
}

function RouteContent({ path, onNavigate }: { path: string; onNavigate: (to: string) => void }) {
  const clean = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  if (clean === '/') return <OverviewPage />;
  if (clean === '/tenants') return <TenantsPage />;
  if (clean === '/plans') return <PlansPage />;
  if (clean === '/sites') return <SitesPage />;
  if (clean === '/subscriptions') return <SubscriptionsPage />;
  if (clean === '/invoices') return <InvoicesPage />;
  if (clean === '/licenses') return <LicensesPage />;
  if (clean === '/telemetry') return <TelemetryPage />;
  if (clean === '/audit-logs') return <AuditLogsPage />;
  return (
    <div>
      <Alert
        tone="warning"
        title="Halaman tidak ditemukan"
        actions={
          <Button size="sm" variant="secondary" onClick={() => onNavigate('/')}>
            Ke Ringkasan
          </Button>
        }
      >
        Rute <span className="kk-mono">{clean}</span> tidak tersedia di portal superadmin.
      </Alert>
    </div>
  );
}
