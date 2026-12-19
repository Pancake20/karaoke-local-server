import type { ReactNode } from 'react';

export interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  label?: string;
}

export function Spinner({ size = 'md', label }: SpinnerProps) {
  const sizeClass = size === 'sm' ? 'kk-spinner-sm' : size === 'lg' ? 'kk-spinner-lg' : '';
  return (
    <span className={`kk-spinner ${sizeClass}`.trim()} role="status" aria-label={label ?? 'Memuat'}>
      <span className="kk-sr-only">{label ?? 'Memuat…'}</span>
    </span>
  );
}

export function LoadingState({ label = 'Memuat data…' }: { label?: string }) {
  return (
    <div className="kk-loading" role="status">
      <Spinner size="lg" label={label} />
      <span>{label}</span>
    </div>
  );
}

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="kk-empty">
      <p className="kk-empty-title">{title}</p>
      {description ? <p className="kk-empty-description">{description}</p> : null}
      {action}
    </div>
  );
}
