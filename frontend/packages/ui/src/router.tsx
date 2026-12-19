import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

export interface RouterValue {
  path: string;
  query: URLSearchParams;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterValue | null>(null);

function normalizeBase(basePath: string): string {
  if (!basePath) return '/';
  return basePath.endsWith('/') ? basePath : `${basePath}/`;
}

export function stripBasePath(pathname: string, basePath: string): string {
  const base = normalizeBase(basePath);
  const baseWithoutSlash = base.slice(0, -1);
  if (pathname === baseWithoutSlash || pathname === base) return '/';
  if (pathname.startsWith(base)) {
    const rest = pathname.slice(base.length - 1);
    return rest.startsWith('/') ? rest : `/${rest}`;
  }
  return pathname.startsWith('/') ? pathname : `/${pathname}`;
}

export function joinAppPath(basePath: string, to: string): string {
  const base = normalizeBase(basePath).slice(0, -1);
  const [pathPart, ...queryParts] = to.split('?');
  const normalizedPath = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const query = queryParts.length > 0 ? `?${queryParts.join('?')}` : '';
  if (normalizedPath === '/') return `${base}/${query}`;
  return `${base}${normalizedPath}${query}`;
}

export interface RouterProviderProps {
  basePath: string;
  children: ReactNode;
}

export function RouterProvider({ basePath, children }: RouterProviderProps) {
  const [location, setLocation] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
  }));

  useEffect(() => {
    const handlePopState = () => {
      setLocation({ pathname: window.location.pathname, search: window.location.search });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback(
    (to: string, options: { replace?: boolean } = {}) => {
      const url = joinAppPath(basePath, to);
      if (options.replace) window.history.replaceState(null, '', url);
      else window.history.pushState(null, '', url);
      setLocation({ pathname: window.location.pathname, search: window.location.search });
    },
    [basePath],
  );

  const value = useMemo<RouterValue>(
    () => ({
      path: stripBasePath(location.pathname, basePath),
      query: new URLSearchParams(location.search),
      navigate,
    }),
    [location, basePath, navigate],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterValue {
  const context = useContext(RouterContext);
  if (!context) throw new Error('useRouter harus dipakai di dalam RouterProvider');
  return context;
}

export interface LinkProps {
  to: string;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
}

export function Link({ to, className, children, onClick }: LinkProps) {
  const router = useRouter();
  return (
    <a
      href={to}
      className={className}
      onClick={(event) => {
        event.preventDefault();
        onClick?.();
        router.navigate(to);
      }}
    >
      {children}
    </a>
  );
}
