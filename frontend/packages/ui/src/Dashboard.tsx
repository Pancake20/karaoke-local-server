import type { ReactNode } from 'react';

export interface MetricCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'default' | 'accent' | 'warning';
}

export function MetricCard({ label, value, hint, tone = 'default' }: MetricCardProps) {
  const toneClass = tone === 'accent' ? ' kk-metric-accent' : tone === 'warning' ? ' kk-metric-warning' : '';
  return (
    <div className={`kk-metric${toneClass}`}>
      <p className="kk-metric-label">{label}</p>
      <p className="kk-metric-value">{value}</p>
      {hint ? <p className="kk-metric-hint">{hint}</p> : null}
    </div>
  );
}

export interface ProgressMeterProps {
  label: string;
  percent: number;
  caption?: ReactNode;
}

export function ProgressMeter({ label, percent, caption }: ProgressMeterProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number.isFinite(percent) ? percent : 0)));
  return (
    <div className="kk-meter">
      <div
        className="kk-meter-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
      >
        <div className="kk-meter-fill" style={{ width: `${clamped}%` }} />
      </div>
      {caption ? <p className="kk-meter-caption">{caption}</p> : null}
    </div>
  );
}

export interface BarChartItem {
  key: string;
  label: string;
  value: number;
  valueLabel: string;
  title?: string;
  highlight?: boolean;
}

export interface BarChartProps {
  items: BarChartItem[];
  ariaLabel: string;
  empty?: ReactNode;
}

export function BarChart({ items, ariaLabel, empty = 'Belum ada data.' }: BarChartProps) {
  if (items.length === 0) {
    return <p className="kk-muted">{empty}</p>;
  }
  const max = Math.max(...items.map((item) => (Number.isFinite(item.value) ? item.value : 0)), 0);
  return (
    <ul className="kk-chart" aria-label={ariaLabel}>
      {items.map((item) => {
        const ratio = max > 0 && Number.isFinite(item.value) ? item.value / max : 0;
        const height = max > 0 ? Math.max(ratio * 100, item.value > 0 ? 6 : 0) : 0;
        return (
          <li className="kk-chart-col" key={item.key} title={item.title}>
            <span className="kk-chart-value">{item.valueLabel}</span>
            <div className="kk-chart-bar-track">
              <div
                className={`kk-chart-bar${item.highlight ? ' kk-chart-bar-accent' : ''}`}
                style={{ height: `${height}%` }}
                aria-hidden="true"
              />
            </div>
            <span className="kk-chart-label">{item.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
