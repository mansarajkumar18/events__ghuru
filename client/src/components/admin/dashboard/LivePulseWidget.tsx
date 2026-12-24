import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';
import { formatInrRaw, formatTimeIst } from '../../../lib/format';

export interface LivePulseData {
  bookings15m: number;
  bookings1h: number;
  revenueTodayInr: number;
  revenueYesterdaySameTimeInr: number;
  revenueVsYesterdayPct: number | null;
  ticketsCheckedInToday: number;
  eventsLiveRightNow: number;
  feed: Array<{
    id: string;
    kind: string;
    title: string;
    detail: string;
    amountInr?: number;
    timestamp: string;
  }>;
  lastUpdatedAt: string;
}

export function LivePulseWidget({
  data,
  loading,
  error,
  paused,
  stale,
  onTogglePause,
  onRetry,
}: {
  data: LivePulseData | null;
  loading: boolean;
  error: string;
  paused: boolean;
  stale: boolean;
  onTogglePause: () => void;
  onRetry: () => void;
}) {
  return (
    <section className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg flex flex-col gap-md shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div className="flex items-center gap-xs">
          <span
            aria-hidden="true"
            className={`w-2.5 h-2.5 rounded-full ${
              error || stale ? 'bg-warning' : paused ? 'bg-muted-text' : 'bg-success eg-pulse-dot'
            }`}
          />
          <div>
            <h2 className="font-headline text-title-md text-main-text">Live Pulse (Asia/Kolkata)</h2>
            <p className="font-body text-label-sm text-muted-text tabular-nums">
              {data ? `Synced ${formatTimeIst(data.lastUpdatedAt)}` : 'Polling every 30s'}
              {paused ? ' • Auto-refresh paused' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-xs">
          {(stale || error) && (
            <StatusPill label="Stale Data" tone="warning" />
          )}
          <button
            type="button"
            onClick={onTogglePause}
            className="min-h-[36px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-sm text-main-text inline-flex items-center gap-micro"
          >
            <span className="material-symbols-outlined text-[16px]">
              {paused ? 'play_arrow' : 'pause'}
            </span>
            {paused ? 'Resume' : 'Pause'}
          </button>
        </div>
      </div>

      {error && <ErrorRetry message={error} onRetry={onRetry} />}

      {loading && !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-sm">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-20 rounded-md bg-page-bg animate-pulse" />
          ))}
        </div>
      ) : (
        data && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-sm">
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">
                  Bookings (15m / 1h)
                </span>
                <p className="font-price text-headline-md text-main-text tabular-nums mt-micro">
                  {data.bookings15m} / {data.bookings1h}
                </p>
              </div>
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">
                  Revenue Today vs Yest.
                </span>
                <p className="font-price text-headline-md text-main-text tabular-nums mt-micro">
                  {formatInrRaw(data.revenueTodayInr)}
                </p>
                <p className="font-label text-label-sm text-muted-text tabular-nums">
                  {data.revenueVsYesterdayPct === null
                    ? `Yest same time: ${formatInrRaw(data.revenueYesterdaySameTimeInr)}`
                    : `${data.revenueVsYesterdayPct > 0 ? '+' : ''}${data.revenueVsYesterdayPct}% vs yesterday`}
                </p>
              </div>
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">
                  Checked In Today
                </span>
                <p className="font-price text-headline-md text-main-text tabular-nums mt-micro">
                  {data.ticketsCheckedInToday}
                </p>
              </div>
              <div className="p-sm rounded-md bg-page-bg border border-border-line">
                <span className="font-label text-label-sm uppercase text-muted-text">
                  Events Live Now
                </span>
                <p className="font-price text-headline-md text-main-text tabular-nums mt-micro">
                  {data.eventsLiveRightNow}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-xs">
              <h3 className="font-label text-label-sm uppercase text-muted-text">
                Recent Activity Feed (Masked PII)
              </h3>
              {data.feed.length === 0 ? (
                <p className="font-body text-label-md text-muted-text">
                  No recent bookings, refunds, or admin actions recorded yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-xs max-h-64 overflow-y-auto pr-micro">
                  {data.feed.map((item) => (
                    <div
                      key={item.id}
                      className="p-xs px-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-label text-label-md text-main-text truncate">
                          {item.title}
                        </p>
                        <p className="font-body text-label-sm text-muted-text truncate">
                          {item.detail}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        {item.amountInr !== undefined && (
                          <p className="font-price text-label-md text-main-text tabular-nums">
                            {formatInrRaw(item.amountInr)}
                          </p>
                        )}
                        <p className="font-label text-label-sm text-muted-text tabular-nums">
                          {formatTimeIst(item.timestamp)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )
      )}
    </section>
  );
}
