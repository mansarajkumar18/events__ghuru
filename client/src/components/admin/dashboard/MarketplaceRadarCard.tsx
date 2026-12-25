import { Link } from 'react-router-dom';
import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';
import { formatInrRaw } from '../../../lib/format';

export interface MarketplaceRadarData {
  generatedAt: string;
  totals: {
    savedAlerts: number;
    liveEvents: number;
    openReports: number;
    highSeverityReports: number;
    atRiskEvents: number;
    lowSupplyCities: number;
  };
  demandGaps: Array<{
    city: string;
    topic: string;
    count: number;
    maxBudget: number | null;
    liveSupply: number;
  }>;
  supplyBreakdown: Array<{
    city: string;
    liveCount: number;
  }>;
  riskFlags: Array<{
    id: string;
    title: string;
    city: string;
    organizerName: string;
    status: string;
    reason: string;
    href: string;
  }>;
}

interface MarketplaceRadarCardProps {
  data: MarketplaceRadarData | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
}

export function MarketplaceRadarCard({
  data,
  loading,
  error,
  onRetry,
}: MarketplaceRadarCardProps) {
  return (
    <section
      aria-labelledby="marketplace-radar-heading"
      className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg flex flex-col gap-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h2
            id="marketplace-radar-heading"
            className="font-headline text-title-md text-main-text flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[20px] text-electric-purple" aria-hidden="true">
              radar
            </span>
            Marketplace Radar
          </h2>
          <p className="font-body text-body-sm text-muted-text">
            Real demand alerts, low-supply cities, and flagged risk items — each paired with a direct action.
          </p>
        </div>
        <Link
          to="/admin/analytics"
          className="min-h-[40px] px-sm rounded-md border border-border-line bg-page-bg text-main-text font-label text-label-sm inline-flex items-center hover:border-electric-purple"
        >
          Open Analytics →
        </Link>
      </div>

      {error ? (
        <ErrorRetry message={error} onRetry={onRetry} />
      ) : loading && !data ? (
        <div className="h-36 rounded-md bg-page-bg animate-pulse" />
      ) : data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-sm">
            <div className="p-sm rounded-md bg-page-bg border border-border-line">
              <span className="font-label text-label-sm uppercase text-muted-text block">Saved Alerts</span>
              <strong className="font-headline text-title-md text-main-text tabular-nums">
                {data.totals.savedAlerts}
              </strong>
            </div>
            <div className="p-sm rounded-md bg-page-bg border border-border-line">
              <span className="font-label text-label-sm uppercase text-muted-text block">Low-Supply Cities</span>
              <strong className="font-headline text-title-md text-warning tabular-nums">
                {data.totals.lowSupplyCities}
              </strong>
            </div>
            <div className="p-sm rounded-md bg-page-bg border border-border-line">
              <span className="font-label text-label-sm uppercase text-muted-text block">At-Risk Events</span>
              <strong className="font-headline text-title-md text-error tabular-nums">
                {data.totals.atRiskEvents}
              </strong>
            </div>
            <div className="p-sm rounded-md bg-page-bg border border-border-line">
              <span className="font-label text-label-sm uppercase text-muted-text block">Open Reports</span>
              <strong className="font-headline text-title-md text-main-text tabular-nums">
                {data.totals.openReports}
                {data.totals.highSeverityReports > 0 && (
                  <span className="font-label text-label-sm text-error ml-xs">
                    ({data.totals.highSeverityReports} urgent)
                  </span>
                )}
              </strong>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-md">
            {/* Demand Gaps */}
            <div className="flex flex-col gap-xs">
              <h3 className="font-label text-label-sm uppercase text-muted-text">
                Top Demand Gaps (From Saved Alerts)
              </h3>
              {data.demandGaps.length === 0 ? (
                <p className="font-body text-body-sm text-muted-text p-sm rounded-md bg-page-bg border border-border-line">
                  No unmet saved-search alerts logged yet. Alerts captured from Explore &amp; zero-result searches appear here.
                </p>
              ) : (
                data.demandGaps.map((gap) => (
                  <div
                    key={`${gap.city}-${gap.topic}`}
                    className="p-sm rounded-md bg-page-bg border border-border-line flex flex-wrap items-center justify-between gap-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-label text-label-md text-main-text truncate">
                        {gap.city} · {gap.topic}
                      </p>
                      <p className="font-body text-label-sm text-muted-text tabular-nums">
                        {gap.count} alert{gap.count === 1 ? '' : 's'} · {gap.liveSupply} live event{gap.liveSupply === 1 ? '' : 's'}
                        {gap.maxBudget ? ` · up to ${formatInrRaw(gap.maxBudget)}` : ''}
                      </p>
                    </div>
                    <Link
                      to="/admin/organizers"
                      className="min-h-[36px] px-sm rounded-md border border-border-line bg-card-surface text-electric-purple font-label text-label-sm inline-flex items-center hover:border-electric-purple"
                    >
                      Recruit
                    </Link>
                  </div>
                ))
              )}
            </div>

            {/* Risk Flags */}
            <div className="flex flex-col gap-xs">
              <h3 className="font-label text-label-sm uppercase text-muted-text">
                At-Risk / Unverified Events
              </h3>
              {data.riskFlags.length === 0 ? (
                <p className="font-body text-body-sm text-success p-sm rounded-md bg-success/5 border border-success/25">
                  No flagged, pending, or unverified live events right now.
                </p>
              ) : (
                data.riskFlags.map((flag) => (
                  <div
                    key={flag.id}
                    className="p-sm rounded-md bg-page-bg border border-border-line flex flex-wrap items-center justify-between gap-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-label text-label-md text-main-text truncate">
                        {flag.title}
                      </p>
                      <p className="font-body text-label-sm text-muted-text">
                        {flag.city} · {flag.organizerName} — {flag.reason}
                      </p>
                    </div>
                    <div className="flex items-center gap-xs shrink-0">
                      <StatusPill
                        label={flag.status === 'FLAGGED' ? 'Flagged' : flag.status === 'PENDING_APPROVAL' ? 'Pending' : 'Unverified'}
                        tone={flag.status === 'FLAGGED' ? 'error' : 'warning'}
                      />
                      <Link
                        to={flag.href}
                        className="min-h-[36px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm inline-flex items-center"
                      >
                        Inspect
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
