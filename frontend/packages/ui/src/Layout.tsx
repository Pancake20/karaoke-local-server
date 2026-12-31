import { useState } from 'react';
import type { ReactNode } from 'react';
import voidIcon from './assets/void-icon.png';
import voidWordmark from './assets/void-wordmark.png';
import voidWordmarkLight from './assets/void-wordmark-light.png';
import { LogoutIcon, SidebarToggleIcon } from './KaraokeIcons';
import { useTheme } from './theme';
import { ThemeToggle } from './ThemeToggle';

export interface NavItem {
  href: string;
  label: string;
  badge?: string | number;
  icon?: ReactNode;
}

export interface AppShellProps {
  brand: ReactNode;
  brandSubtitle?: string;
  brandMark?: string;
  nav: NavItem[];
  activePath: string;
  onNavigate: (href: string) => void;
  basePath?: string;
  user?: { name: string; roleLabel?: string };
  onLogout?: () => void;
  topbar?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

const SIDEBAR_STORAGE_KEY = 'kk.sidebar.collapsed';
const NAV_ID = 'kk-primary-nav';

function readCollapsedPreference(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsedPreference(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage may be blocked (private mode or policy); collapse still works for this session.
  }
}

function resolveHref(basePath: string, href: string): string {
  const base = basePath.endsWith('/') ? basePath : `${basePath}/`;
  const normalized = href.startsWith('/') ? href.slice(1) : href;
  return `${base}${normalized}`;
}

function initialOf(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed.charAt(0).toUpperCase() : '?';
}

export function AppShell({
  brand,
  brandSubtitle,
  brandMark,
  nav,
  activePath,
  onNavigate,
  basePath = '/',
  user,
  onLogout,
  topbar,
  footer,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(readCollapsedPreference);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { theme } = useTheme();
  const brandWordmark = theme === 'dark' ? voidWordmarkLight : voidWordmark;
  const brandLabel =
    (typeof brand === 'string' && brand.trim().length > 0 ? brand.trim() : '') ||
    (brandMark && brandMark.trim().length > 0 ? brandMark.trim() : '') ||
    'Void';
  const toggleLabel = collapsed ? 'Buka sidebar' : 'Ciutkan sidebar';
  const mobileToggleLabel = mobileMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi';

  const toggleSidebar = () => {
    setCollapsed((previous) => {
      const next = !previous;
      writeCollapsedPreference(next);
      return next;
    });
  };

  return (
    <div
      className={`kk-shell${collapsed ? ' kk-shell-collapsed' : ''}${mobileMenuOpen ? ' kk-shell-mobile-open' : ''}`}
    >
      {mobileMenuOpen ? (
        <div
          className="kk-sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setMobileMenuOpen(false)}
        />
      ) : null}
      <aside className="kk-sidebar">
        <div className="kk-brand">
          <button
            type="button"
            className="kk-mobile-menu-toggle"
            aria-expanded={mobileMenuOpen}
            aria-controls={NAV_ID}
            aria-label={mobileToggleLabel}
            title={mobileToggleLabel}
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            <SidebarToggleIcon collapsed={!mobileMenuOpen} />
          </button>
          <span className="kk-brand-mark" aria-hidden="true">
            <img className="kk-brand-icon" src={voidIcon} alt="" width={44} height={44} />
          </span>
          <div className="kk-brand-text">
            <img
              className="kk-brand-wordmark"
              src={brandWordmark}
              alt={brandLabel}
              width={83}
              height={26}
            />
            {brandSubtitle ? <div className="kk-brand-subtitle">{brandSubtitle}</div> : null}
          </div>
          <button
            type="button"
            className="kk-sidebar-toggle"
            aria-expanded={!collapsed}
            aria-controls={NAV_ID}
            aria-label={toggleLabel}
            title={toggleLabel}
            onClick={toggleSidebar}
          >
            <SidebarToggleIcon collapsed={collapsed} />
          </button>
        </div>
        <nav id={NAV_ID} className="kk-nav" aria-label="Navigasi utama">
          {nav.map((item) => {
            const active =
              activePath === item.href || (item.href !== '/' && activePath.startsWith(`${item.href}/`));
            return (
              <a
                key={item.href}
                href={resolveHref(basePath, item.href)}
                className={`kk-nav-link${active ? ' kk-nav-link-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? item.label : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  setMobileMenuOpen(false);
                  onNavigate(item.href);
                }}
              >
                {item.icon ? (
                  <span className="kk-nav-icon" aria-hidden="true">
                    {item.icon}
                  </span>
                ) : null}
                <span className="kk-nav-label">{item.label}</span>
                {item.badge !== undefined && item.badge !== '' ? (
                  <span className="kk-nav-badge">{item.badge}</span>
                ) : null}
              </a>
            );
          })}
          <div id="kk-mobile-sidebar-actions" className="kk-mobile-sidebar-actions" />
        </nav>
        {user ? (
          <div className="kk-userbox">
            <span className="kk-user-avatar" aria-hidden="true">
              {initialOf(user.name)}
            </span>
            <div className="kk-user-meta">
              <div className="kk-user-name">{user.name}</div>
              {user.roleLabel ? <div className="kk-user-role">{user.roleLabel}</div> : null}
            </div>
            {onLogout ? (
              <>
                <ThemeToggle className="kk-mobile-theme-toggle" />
                <div id="kk-mobile-header-actions" className="kk-mobile-header-actions" />
                <button
                  type="button"
                  className="kk-btn kk-btn-danger kk-btn-sm kk-logout"
                  onClick={onLogout}
                  aria-label="Keluar"
                  title="Keluar"
                >
                  <LogoutIcon className="kk-logout-icon" />
                  <span className="kk-logout-label">Keluar</span>
                </button>
              </>
            ) : null}
          </div>
        ) : null}
        {footer ? <div className="kk-sidebar-footer">{footer}</div> : null}
      </aside>
      <main className="kk-main">
        <div className="kk-shell-topbar">
          {topbar}
          <ThemeToggle />
        </div>
        {children}
      </main>
    </div>
  );
}

export interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <header className="kk-page-header">
      <div>
        <h1 className="kk-page-title">{title}</h1>
        {subtitle ? <p className="kk-page-subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="kk-page-actions">{actions}</div> : null}
    </header>
  );
}
