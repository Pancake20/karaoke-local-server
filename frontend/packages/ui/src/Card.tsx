import type { ReactNode } from 'react';

export interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Card({ title, subtitle, actions, children, className }: CardProps) {
  return (
    <section className={['kk-card', className].filter(Boolean).join(' ')}>
      {title || actions ? (
        <div className="kk-card-head">
          <div>
            {title ? <h3 className="kk-card-title">{title}</h3> : null}
            {subtitle ? <p className="kk-card-subtitle">{subtitle}</p> : null}
          </div>
          {actions ? <div className="kk-row">{actions}</div> : null}
        </div>
      ) : null}
      <div className="kk-card-body">{children}</div>
    </section>
  );
}

export interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'danger';
}

export function StatCard({ label, value, hint, tone = 'default' }: StatCardProps) {
  return (
    <div className={`kk-stat kk-stat-${tone}`}>
      <p className="kk-stat-label">{label}</p>
      <p className="kk-stat-value">{value}</p>
      {hint ? <p className="kk-stat-hint">{hint}</p> : null}
    </div>
  );
}
