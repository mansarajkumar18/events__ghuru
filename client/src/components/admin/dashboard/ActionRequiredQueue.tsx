import { Link } from 'react-router-dom';
import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';
import { formatInrRaw } from '../../../lib/format';

export interface ActionQueueItem {
  id: string;
  type: string;
  label: string;
  count: number;
  amountInr?: number;
  oldestAt: string | null;
  ageHours: number;
  severity: 'NORMAL' | 'AGEING' | 'CRITICAL';
  href: string;
}

export function ActionRequiredQueue({
  items,
  loading,
  error,
  onRetry,
}: {
  items: ActionQueueItem[];
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  return (
    <section className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg flex flex-col gap-sm shadow-[0_8px_30px_rgba(11,16,38,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h2 className="font-headline text-title-md text-main-text">Action Required Queue</h2>
          <p className="font-body text-label-md text-muted-text">
            Prioritised operational backlog ordered by severity &amp; SLA ageing
          </p>
        </div>
        <StatusPill
          label={items.length === 0 ? 'All Clear' : `${items.length} Queue(s)`}
          tone={
            items.some((i) => i.severity === 'CRITICAL')
              ? 'error'
              : items.length > 0
                ? 'warning'
                : 'success'
          }
        />
      </div>

      {loading ? (
        <div className="flex flex-col gap-xs">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 rounded-md bg-page-bg animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <ErrorRetry message={error} onRetry={onRetry} />
      ) : items.length === 0 ? (
        <div className="p-md rounded-md bg-success/10 border border-success/25 flex items-center gap-sm">
          <span className="material-symbols-outlined text-success">check_circle</span>
          <div>
            <p className="font-label text-label-lg text-main-text">All clear</p>
            <p className="font-body text-label-md text-muted-text">
              Zero pending approvals, KYC checks, refunds, flags, or payment failures right now.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-xs">
          {items.map((item) => (
            <div
              key={item.id}
              className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col sm:flex-row sm:items-center justify-between gap-sm"
            >
              <div className="flex flex-wrap items-center gap-sm min-w-0">
                <StatusPill
                  label={item.severity}
                  tone={
                    item.severity === 'CRITICAL'
                      ? 'error'
                      : item.severity === 'AGEING'
                        ? 'warning'
                        : 'purple'
                  }
                />
                <div className="min-w-0">
                  <p className="font-label text-label-lg text-main-text">{item.label}</p>
                  <p className="font-body text-label-sm text-muted-text tabular-nums">
                    {item.count} item(s)
                    {item.amountInr !== undefined && item.amountInr > 0
                      ? ` • ${formatInrRaw(item.amountInr)}`
                      : ''}
                    {item.oldestAt ? ` • Oldest waiting ${item.ageHours}h` : ''}
                  </p>
                </div>
              </div>
              <Link
                to={item.href}
                className="min-h-[40px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center justify-center shrink-0 hover:bg-navy-surface"
              >
                Open Queue →
              </Link>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
