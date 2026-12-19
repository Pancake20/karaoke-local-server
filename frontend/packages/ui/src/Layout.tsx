import type { ReactNode } from 'react';

export interface NavItem {
  href: string;
  label: string;
  badge?: string | number;
}

export interface AppShellProps {
  brand: ReactNode;
  brandSubtitle?: string;
  nav: NavItem[];
  activePath: string;
  onNavigate: (href: string) => void;
  basePath?: string;
  user?: { name: string; roleLabel?: string };
  onLogout?: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

function resolveHref(basePath: string, href: string): string {
  const base = basePath.endsWith('/') ? basePath : `${basePath}/`;
  const normalized = href.startsWith('/') ? href.slice(1) : href;
  return `${base}${normalized}`;
}

export function AppShell({
  brand,
  brandSubtitle,
  nav,
  activePath,
  onNavigate,
  basePath = '/',
  user,
  onLogout,
  footer,
  children,
}: AppShellProps) {
  return (
    <div className="kk-shell">
      <aside className="kk-sidebar">
        <div className="kk-brand">
          <div className="kk-brand-name">{brand}</div>
          {brandSubtitle ? <div className="kk-brand-subtitle">{brandSubtitle}</div> : null}
        </div>
        <nav className="kk-nav" aria-label="Navigasi utama">
          {nav.map((item) => {
            const active =
              activePath === item.href || (item.href !== '/' && activePath.startsWith(`${item.href}/`));
            return (
              <a
                key={item.href}
                href={resolveHref(basePath, item.href)}
                className={`kk-nav-link${active ? ' kk-nav-link-active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  onNavigate(item.href);
                }}
              >
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge !== '' ? (
                  <span className="kk-nav-badge">{item.badge}</span>
                ) : null}
              </a>
            );
          })}
        </nav>
        {user ? (
          <div className="kk-userbox">
            <div>
              <div className="kk-user-name">{user.name}</div>
              {user.roleLabel ? <div className="kk-user-role">{user.roleLabel}</div> : null}
            </div>
            {onLogout ? (
              <button type="button" className="kk-btn kk-btn-secondary kk-btn-sm" onClick={onLogout}>
                Keluar
              </button>
            ) : null}
          </div>
        ) : null}
        {footer}
      </aside>
      <main className="kk-main">{children}</main>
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
