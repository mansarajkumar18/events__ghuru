import { Link } from 'react-router-dom';

function buildPolylinePoints(series: number[]): string {
  if (series.length === 0) return '2,24 70,24';
  if (series.length === 1) return series[0] > 0 ? '2,14 70,14' : '2,24 70,24';
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min;
  return series
    .map((val, idx) => {
      const x = Math.round(2 + (idx / (series.length - 1)) * 68);
      const y = span === 0 ? (val > 0 ? 14 : 24) : Math.round(24 - ((val - min) / span) * 20);
      return `${x},${y}`;
    })
    .join(' ');
}

export function KpiCard({
  label,
  value,
  subtitle,
  delta,
  deltaTone = 'success',
  stroke = 'var(--eg-success)',
  points,
  series,
  to,
  loading = false,
  emptyLabel,
}: {
  label: string;
  value: string;
  subtitle?: string;
  delta?: string;
  deltaTone?: 'success' | 'error' | 'neutral';
  stroke?: string;
  points?: string;
  series?: number[];
  to?: string;
  loading?: boolean;
  emptyLabel?: string;
}) {
  if (loading) {
    return (
      <article className="bg-card-surface border border-border-line rounded-lg p-md shadow-sm flex flex-col gap-xs h-full animate-pulse">
        <div className="h-3.5 w-28 bg-border-line rounded" />
        <div className="h-8 w-24 bg-border-line rounded" />
        <div className="h-3.5 w-36 bg-border-line rounded" />
      </article>
    );
  }

  const polylinePoints = series !== undefined ? buildPolylinePoints(series) : points ?? '2,24 70,24';
  const toneClasses =
    deltaTone === 'error'
      ? 'bg-error/15 text-error'
      : deltaTone === 'neutral'
        ? 'bg-page-bg text-secondary-text border border-border-line'
        : 'bg-success/15 text-main-text';

  const inner = (
    <article
      className={`bg-card-surface border border-border-line rounded-lg p-md shadow-sm flex flex-col gap-xs h-full ${
        to ? 'eg-card-hover hover:border-electric-purple/50' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-xs">
        <span className="font-label text-label-sm uppercase text-secondary-text">{label}</span>
        {to && (
          <span className="material-symbols-outlined text-[16px] text-secondary-text shrink-0" aria-hidden="true">
            arrow_outward
          </span>
        )}
      </div>
      <div className="flex items-end justify-between gap-sm">
        <span className="font-headline text-kpi text-main-text tabular-nums">
          {emptyLabel ?? value}
        </span>
        <svg width="72" height="28" viewBox="0 0 72 28" aria-hidden="true" className="shrink-0">
          <polyline fill="none" stroke={stroke} strokeWidth="2.5" points={polylinePoints} />
        </svg>
      </div>
      {subtitle && <p className="font-body text-caption text-secondary-text tabular-nums">{subtitle}</p>}
      {delta && (
        <span className={`px-xs py-micro rounded-full font-label text-label-sm w-fit tabular-nums ${toneClasses}`}>
          {delta}
        </span>
      )}
    </article>
  );

  if (to) {
    return (
      <Link to={to} className="block focus:outline-none focus:ring-2 focus:ring-electric-purple rounded-lg">
        {inner}
      </Link>
    );
  }
  return inner;
}
