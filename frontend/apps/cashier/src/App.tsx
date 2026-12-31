import { useEffect, useState } from 'react';
import { ApiError, errorMessage } from '@karaoke/api-client';
import type { LocalSession } from '@karaoke/api-client';
import { APP_BASE_PATHS, APP_NAME, LOCAL_ROLE_LABELS, can, labelFor } from '@karaoke/shared';
import type { LocalUser } from '@karaoke/shared';
import {
  Alert,
  AppShell,
  BrandingIcon,
  Button,
  DashboardIcon,
  DevicesIcon,
  FnbIcon,
  LoadingState,
  PlayCircleIcon,
  ReportsIcon,
  RoomsIcon,
  RoomTypesIcon,
  RouterProvider,
  ToastProvider,
  TransactionsIcon,
  UsersIcon,
  WalletIcon,
  useRouter,
} from '@karaoke/ui';
import type { NavItem } from '@karaoke/ui';
import { api, applySession, tokenStore } from './api';
import { CashierNotificationCenter } from './components/CashierNotificationCenter';
import { WaitressCallNotifier } from './components/WaitressCallNotifier';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { OpenSessionPage } from './pages/OpenSessionPage';
import { RoomsPage } from './pages/RoomsPage';
import { RoomTypesPage } from './pages/RoomTypesPage';
import { DevicesPage } from './pages/DevicesPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { ReportsPage } from './pages/ReportsPage';
import { UsersPage } from './pages/UsersPage';
import { BrandingPage } from './pages/BrandingPage';
import { FnbMenuPage } from './pages/FnbMenuPage';
import { ShiftsPage } from './pages/ShiftsPage';

export function App() {
  return (
    <ToastProvider>
      <CashierApp />
    </ToastProvider>
  );
}

function CashierApp() {
  const [session, setSession] = useState<LocalSession | null>(() => tokenStore.getLocalSession());
  const [checking, setChecking] = useState(() => Boolean(tokenStore.getLocalSession()));
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    const saved = tokenStore.getLocalSession();
    if (!saved) {
      setChecking(false);
      return;
    }
    api.setToken(saved.token);
    let cancelled = false;
    api
      .me()
      .then(({ user }) => {
        if (cancelled) return;
        const verified: LocalSession = { token: saved.token, user };
        applySession(verified);
        setSession(verified);
        setChecking(false);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        if (caught instanceof ApiError && (caught.isUnauthenticated || caught.isForbidden)) {
          tokenStore.clearLocalSession();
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

  const handleLoggedIn = (next: LocalSession) => {
    tokenStore.setLocalSession(next);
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
    tokenStore.clearLocalSession();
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
    <RouterProvider basePath={APP_BASE_PATHS.cashier}>
      <CashierShell user={session.user} onLogout={() => void handleLogout()} />
    </RouterProvider>
  );
}

export function buildNav(user: LocalUser): NavItem[] {
  const nav: NavItem[] = [
    { href: '/', label: 'Dashboard', icon: <DashboardIcon /> },
  ];
  if (can(user.role, 'sessions.operate')) {
    nav.push({ href: '/open-session', label: 'Buka Sesi', icon: <PlayCircleIcon /> });
  }
  nav.push(
    { href: '/rooms', label: 'Ruangan', icon: <RoomsIcon /> },
    { href: '/room-types', label: 'Tipe Ruangan', icon: <RoomTypesIcon /> },
    { href: '/devices', label: 'Perangkat', icon: <DevicesIcon /> },
    { href: '/transactions', label: 'Transaksi', icon: <TransactionsIcon /> },
  );
  if (can(user.role, 'fnb.manage')) nav.push({ href: '/fnb', label: 'Menu F&B', icon: <FnbIcon /> });
  if (can(user.role, 'shifts.manage')) nav.push({ href: '/shifts', label: 'Shift Kasir', icon: <WalletIcon /> });
  if (can(user.role, 'reports.view')) nav.push({ href: '/reports', label: 'Laporan', icon: <ReportsIcon /> });
  if (can(user.role, 'users.manage')) nav.push({ href: '/users', label: 'Pengguna', icon: <UsersIcon /> });
  if (can(user.role, 'branding.manage')) {
    nav.push({ href: '/branding', label: 'Branding', icon: <BrandingIcon /> });
  }
  return nav;
}

function CashierShell({ user, onLogout }: { user: LocalUser; onLogout: () => void }) {
  const router = useRouter();

  return (
    <AppShell
      brand={APP_NAME}
      brandSubtitle="Kasir & Site Admin"
      nav={buildNav(user)}
      activePath={router.path}
      onNavigate={(href) => router.navigate(href)}
      basePath={APP_BASE_PATHS.cashier}
      user={{ name: user.name, roleLabel: labelFor(LOCAL_ROLE_LABELS, user.role) }}
      onLogout={onLogout}
      footer={<div className="kk-muted" style={{ fontSize: '0.75rem', marginTop: '0.75rem' }}>API Contract v1.8.0</div>}
    >
      <CashierNotificationCenter role={user.role} />
      <WaitressCallNotifier role={user.role} />
      <RouteContent path={router.path} user={user} onNavigate={router.navigate} />
    </AppShell>
  );
}

export function RouteContent({
  path,
  user,
  onNavigate,
}: {
  path: string;
  user: LocalUser;
  onNavigate: (to: string) => void;
}) {
  const clean = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  const denied = (message: string) => (
    <Alert
      tone="warning"
      title="Akses ditolak"
      actions={
        <Button size="sm" variant="secondary" onClick={() => onNavigate('/')}>
          Ke Dashboard
        </Button>
      }
    >
      {message}
    </Alert>
  );

  if (clean === '/') return <DashboardPage role={user.role} onNavigate={onNavigate} />;
  if (clean === '/open-session') return <OpenSessionPage role={user.role} onNavigate={onNavigate} />;
  if (clean === '/rooms') return <RoomsPage role={user.role} />;
  if (clean === '/room-types') return <RoomTypesPage role={user.role} />;
  if (clean === '/devices') return <DevicesPage role={user.role} />;
  if (clean === '/transactions') return <TransactionsPage />;
  if (clean === '/fnb') return <FnbMenuPage role={user.role} onNavigate={onNavigate} />;
  if (clean === '/shifts') return <ShiftsPage role={user.role} onNavigate={onNavigate} />;
  if (clean === '/reports') {
    if (!can(user.role, 'reports.view')) return denied('Hanya owner yang dapat melihat laporan.');
    return <ReportsPage />;
  }
  if (clean === '/users') {
    if (!can(user.role, 'users.manage')) return denied('Hanya owner yang dapat mengelola pengguna.');
    return <UsersPage currentUser={user} />;
  }
  if (clean === '/branding') {
    if (!can(user.role, 'branding.manage')) return denied('Hanya owner yang dapat mengelola branding.');
    return <BrandingPage />;
  }
  return (
    <Alert
      tone="warning"
      title="Halaman tidak ditemukan"
      actions={
        <Button size="sm" variant="secondary" onClick={() => onNavigate('/')}>
          Ke Dashboard
        </Button>
      }
    >
      Rute <span className="kk-mono">{clean}</span> tidak tersedia di portal kasir.
    </Alert>
  );
}
