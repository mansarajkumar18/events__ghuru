import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { StatusPill } from './StatusPill';
import { EmptyState, ErrorRetry } from './StateViews';

export interface DataColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
}

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  loading = false,
  error = '',
  onRetry,
  emptyTitle = 'No matching records',
  emptyMessage = 'Try adjusting active filters.',
  stickyHeader = true,
  initialDensity = 'comfortable',
  bulkActions,
  rowActions,
}: {
  columns: DataColumn<T>[];
  rows: T[];
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyMessage?: string;
  stickyHeader?: boolean;
  initialDensity?: 'comfortable' | 'compact';
  bulkActions?: (selectedIds: string[], clearSelection: () => void) => React.ReactNode;
  rowActions?: (row: T) => React.ReactNode;
}) {
  const [density, setDensity] = useState<'comfortable' | 'compact'>(initialDensity);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  if (error && onRetry) {
    return <ErrorRetry message={error} onRetry={onRetry} />;
  }

  const allSelected = rows.length > 0 && rows.every((r) => selectedIds.includes(r.id));
  const toggleAll = () => {
    setSelectedIds(allSelected ? [] : rows.map((r) => r.id));
  };
  const toggleOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div
      data-density={density}
      className="bg-card-surface border border-border-line rounded-lg shadow-sm overflow-hidden flex flex-col"
    >
      <div className="px-md py-xs border-b border-border-line bg-page-bg flex flex-wrap items-center justify-between gap-sm">
        <span className="font-label text-label-sm uppercase text-secondary-text tabular-nums">
          {rows.length} row{rows.length === 1 ? '' : 's'}
        </span>
        <div className="inline-flex items-center gap-xs" role="group" aria-label="Table density">
          {(['comfortable', 'compact'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setDensity(mode)}
              aria-pressed={density === mode}
              className={`min-h-[36px] px-sm rounded-md font-label text-label-sm capitalize border ${
                density === mode
                  ? 'bg-deep-navy text-card-surface border-deep-navy'
                  : 'bg-card-surface text-secondary-text border-border-line'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {bulkActions && selectedIds.length > 0 && (
        <div className="px-md py-xs bg-purple-light border-b border-electric-purple/30 flex flex-wrap items-center justify-between gap-sm">
          <span className="font-label text-label-md text-purple-deep tabular-nums">
            {selectedIds.length} selected
          </span>
          <div className="flex flex-wrap items-center gap-xs">
            {bulkActions(selectedIds, () => setSelectedIds([]))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="p-md space-y-xs animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-11 rounded bg-border-line/70" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="p-md">
          <EmptyState title={emptyTitle} message={emptyMessage} />
        </div>
      ) : (
        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-left border-collapse">
            <thead
              className={`bg-page-bg border-b border-border-line font-label text-label-sm uppercase text-secondary-text ${
                stickyHeader ? 'sticky top-0 z-10' : ''
              }`}
            >
              <tr>
                {bulkActions && (
                  <th className="w-10 px-sm py-xs">
                    <input
                      type="checkbox"
                      aria-label="Select all rows"
                      checked={allSelected}
                      onChange={toggleAll}
                    />
                  </th>
                )}
                {columns.map((col) => (
                  <th
                    key={col.key}
                    style={{ padding: 'var(--eg-cell-py) var(--eg-cell-px)' }}
                    className={col.align === 'right' ? 'text-right' : 'text-left'}
                  >
                    {col.header}
                  </th>
                ))}
                {rowActions && (
                  <th style={{ padding: 'var(--eg-cell-py) var(--eg-cell-px)' }} className="text-right">
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-line font-body text-body-sm text-main-text">
              {rows.map((row) => (
                <tr
                  key={row.id}
                  style={{ minHeight: 'var(--eg-row-min-h)' }}
                  className="hover:bg-page-bg/60 transition-colors"
                >
                  {bulkActions && (
                    <td className="px-sm py-xs">
                      <input
                        type="checkbox"
                        aria-label={`Select row ${row.id}`}
                        checked={selectedIds.includes(row.id)}
                        onChange={() => toggleOne(row.id)}
                      />
                    </td>
                  )}
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      style={{ padding: 'var(--eg-cell-py) var(--eg-cell-px)' }}
                      className={col.align === 'right' ? 'text-right tabular-nums' : ''}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                  {rowActions && (
                    <td style={{ padding: 'var(--eg-cell-py) var(--eg-cell-px)' }} className="text-right">
                      {rowActions(row)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function QueueRow({
  severity,
  label,
  count,
  detail,
  ageLabel,
  ctaLabel = 'Resolve',
  to,
}: {
  severity: 'CRITICAL' | 'AGEING' | 'NORMAL';
  label: string;
  count: number;
  detail: string;
  ageLabel: string;
  ctaLabel?: string;
  to: string;
}) {
  const tone =
    severity === 'CRITICAL' ? 'error' : severity === 'AGEING' ? 'warning' : 'neutral';
  return (
    <div className="p-sm rounded-md bg-card-surface border border-border-line flex flex-wrap items-center justify-between gap-sm shadow-sm">
      <div className="flex flex-col gap-micro min-w-0">
        <div className="flex items-center gap-xs flex-wrap">
          <StatusPill label={severity} tone={tone} />
          <span className="font-label text-label-md text-main-text">{label}</span>
          <span className="px-xs py-micro rounded-full bg-page-bg font-label text-label-sm tabular-nums text-main-text">
            {count}
          </span>
        </div>
        <p className="font-body text-body-sm text-secondary-text">
          {detail} • Oldest {ageLabel}
        </p>
      </div>
      <Link
        to={to}
        className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center hover:bg-navy-surface shrink-0"
      >
        {ctaLabel}
      </Link>
    </div>
  );
}

export function TrendChart({
  points,
}: {
  points: Array<{ label: string; primary: number; secondary?: number }>;
}) {
  const maxVal = Math.max(1, ...points.map((p) => p.primary));
  return (
    <div className="h-44 flex items-end gap-xs overflow-x-auto pt-sm pb-xs">
      {points.map((pt) => (
        <div key={pt.label} className="min-w-[44px] flex-1 h-full flex flex-col items-center justify-end gap-micro">
          <div className="w-full h-32 flex items-end justify-center gap-1">
            <div
              style={{
                height: `${Math.max(4, Math.round((pt.primary / maxVal) * 100))}%`,
                backgroundColor: 'var(--eg-chart-1)',
              }}
              className="w-3 rounded-t-sm"
            />
            {pt.secondary !== undefined && (
              <div
                style={{
                  height: `${Math.max(4, Math.round((pt.secondary / maxVal) * 100))}%`,
                  backgroundColor: 'var(--eg-chart-3)',
                }}
                className="w-2.5 rounded-t-sm"
              />
            )}
          </div>
          <span className="font-label text-label-sm text-secondary-text tabular-nums">{pt.label}</span>
        </div>
      ))}
    </div>
  );
}

export function FunnelChart({
  stages,
}: {
  stages: Array<{ label: string; count: number; pctFromFirstLabel: string; pctFromPrevLabel: string; pctValue: number }>;
}) {
  return (
    <div className="flex flex-col gap-xs">
      {stages.map((st, idx) => (
        <div key={st.label} className="flex flex-col gap-micro">
          <div className="flex justify-between font-label text-label-sm gap-xs">
            <span className="text-main-text">{st.label}</span>
            <span className="tabular-nums text-secondary-text">
              <strong className="text-main-text">{st.count.toLocaleString('en-IN')}</strong> ({st.pctFromFirstLabel} of views
              {idx > 0 && st.pctFromPrevLabel !== '—' ? ` • ${st.pctFromPrevLabel} vs prev` : ''})
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-page-bg overflow-hidden">
            <div
              style={{
                width: `${st.count > 0 ? Math.max(2, Math.min(100, st.pctValue)) : 0}%`,
                backgroundColor: 'var(--eg-chart-1)',
              }}
              className="h-full rounded-full"
            />
          </div>
        </div>
      ))}
    </div>
  );
}
