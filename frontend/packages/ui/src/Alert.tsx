import type { ReactNode } from 'react';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}

export function Alert({ tone = 'info', title, children, actions }: AlertProps) {
  return (
    <div className={`kk-alert kk-alert-${tone}`} role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}>
      <div className="kk-alert-body">
        {title ? <p className="kk-alert-title">{title}</p> : null}
        {children ? <div className="kk-alert-content">{children}</div> : null}
      </div>
      {actions ? <div className="kk-row">{actions}</div> : null}
    </div>
  );
}
