import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { KpiCard } from '../../components/ui/KpiCard';
import { StatusPill } from '../../components/ui/StatusPill';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { BookingRecord, EventDoc, OrganizerProfile } from '../../types';

interface ActionItem {
  id: string;
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  title: string;
  detail: string;
  link: string;
  ctaLabel: string;
}

interface SalesPoint {
  dateKey: string;
  label: string;
  revenueInr: number;
  tickets: number;
  orders: number;
}

interface DashboardData {
  organizerProfile: OrganizerProfile | null;
  kpis: {
    totalRevenueInr: number;
    totalCollectedInr?: number;
    ticketsSold: number;
    totalBookings: number;
    checkedInCount: number;
    liveEventsCount: number;
    pendingApprovalCount?: number;
    refundsProcessedInr?: number;
    pendingRefundsCount?: number;
    netPayableInr?: number;
  };
  payoutBlockedReason?: string | null;
  salesSeries?: SalesPoint[];
  actionItems?: ActionItem[];
  events: EventDoc[];
  recentBookings: BookingRecord[];
  nextPayout: {
    payoutRef: string;
    amountInr: number;
    periodLabel: string;
    status: string;
  };
}

export function OrganizerDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<DashboardData>('/organizer/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load organizer dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const salesSeries = data?.salesSeries ?? [];
  const maxSalesBar = Math.max(1, ...salesSeries.map((s) => s.revenueInr));
  const actionItems = data?.actionItems ?? [];

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Overview — {data?.organizerProfile?.brandName || 'Organizer Studio'}
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Confirmed ticket revenue, gate check-ins &amp; settlement health reconciled with the platform ledger.
          </p>
        </div>
        <div className="flex flex-wrap gap-xs">
          <Link
            to="/organizer/scanner"
            className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              qr_code_scanner
            </span>
            Scan Tickets
          </Link>
          <Link
            to="/organizer/attendees"
            className="min-h-[44px] px-md rounded-md bg-card-surface border border-border-line text-main-text font-label text-label-md inline-flex items-center gap-xs hover:border-electric-purple"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              campaign
            </span>
            Notify Attendees
          </Link>
        </div>
      </div>

      {error && <ErrorRetry message={error} onRetry={load} />}

      {loading ? (
        <CardSkeleton count={3} />
      ) : (
        <>
          {/* Action Items Queue */}
          {actionItems.length > 0 && (
            <section className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg flex flex-col gap-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-title-md text-main-text">
                  Action Items ({actionItems.length})
                </h2>
                <span className="font-label text-label-sm uppercase text-muted-text">
                  Needs attention
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
                {actionItems.map((item) => (
                  <div
                    key={item.id}
                    className={`p-sm rounded-md border flex flex-col sm:flex-row sm:items-start sm:justify-between gap-sm ${
                      item.severity === 'HIGH'
                        ? 'bg-error/5 border-error/25'
                        : 'bg-warning/5 border-warning/30'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-label text-label-lg text-main-text">{item.title}</p>
                      <p className="font-body text-label-sm text-muted-text mt-micro">{item.detail}</p>
                    </div>
                    <Link
                      to={item.link}
                      className="min-h-[36px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm inline-flex items-center justify-center whitespace-nowrap shrink-0 w-fit"
                    >
                      {item.ctaLabel}
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 4 Reconciled KPI CARDS */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-md">
            <KpiCard
              label="Ticket Sales (Confirmed)"
              value={formatInrRaw(data?.kpis.totalRevenueInr || 0)}
              delta={`${data?.kpis.totalBookings || 0} confirmed order${data?.kpis.totalBookings === 1 ? '' : 's'}`}
              stroke="#12B76A"
            />
            <KpiCard
              label="Tickets Sold"
              value={String(data?.kpis.ticketsSold || 0)}
              delta={`${data?.kpis.checkedInCount || 0} checked in at gate`}
              stroke="#7C3AED"
            />
            <KpiCard
              label="Refunds Processed"
              value={formatInrRaw(data?.kpis.refundsProcessedInr || 0)}
              delta={`${data?.kpis.pendingRefundsCount || 0} pending review`}
              stroke="#FF6B1A"
            />
            <KpiCard
              label="Events Active"
              value={String(data?.kpis.liveEventsCount || 0)}
              delta={`${data?.kpis.pendingApprovalCount || 0} pending approval`}
              stroke="#7C3AED"
            />
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg">
            {/* Daily Confirmed Sales Chart */}
            <section className="lg:col-span-8 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
              <div className="flex items-center justify-between gap-xs">
                <h2 className="font-headline text-title-md text-main-text">
                  Confirmed Ticket Sales Trend
                </h2>
                <span className="font-label text-label-sm text-muted-text uppercase tabular-nums">
                  {salesSeries.length} Active Day{salesSeries.length === 1 ? '' : 's'}
                </span>
              </div>
              {salesSeries.length === 0 ? (
                <div className="h-52 rounded-md bg-page-bg border border-border-line flex flex-col items-center justify-center text-center p-md">
                  <p className="font-title text-label-lg text-main-text">No confirmed sales yet</p>
                  <p className="font-body text-body-md text-muted-text mt-micro">
                    Daily revenue bars populate automatically once attendees complete bookings.
                  </p>
                </div>
              ) : (
                <div className="h-52 flex items-end justify-between gap-sm pt-md overflow-x-auto">
                  {salesSeries.map((pt) => {
                    const pct = Math.max(12, Math.round((pt.revenueInr / maxSalesBar) * 100));
                    return (
                      <div
                        key={pt.dateKey}
                        className="flex-1 min-w-[52px] flex flex-col items-center gap-xs h-full justify-end"
                      >
                        <span className="font-label text-label-sm text-muted-text tabular-nums">
                          {formatInrRaw(pt.revenueInr)}
                        </span>
                        <div
                          style={{ height: `${pct}%` }}
                          title={`${pt.label}: ${pt.tickets} ticket(s), ${pt.orders} order(s)`}
                          className="w-full max-w-[48px] rounded-t-md bg-gradient-to-t from-electric-purple to-purple-light"
                        />
                        <span className="font-label text-label-sm text-muted-text truncate max-w-full">
                          {pt.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Reconciled Next Payout Card */}
            <section className="lg:col-span-4 bg-deep-navy text-card-surface rounded-lg p-lg flex flex-col justify-between gap-md">
              <div>
                <span className="px-xs py-micro rounded-full bg-navy-surface text-purple-light font-label text-label-sm uppercase">
                  Settlement Ledger • {data?.nextPayout?.status || 'NONE'}
                </span>
                <h2 className="font-headline text-headline-md mt-sm tabular-nums">
                  {data?.nextPayout?.status === 'SCHEDULED' ? 'Scheduled Batch: ' : 'Payable: '}
                  {formatInrRaw(data?.nextPayout?.amountInr ?? 0)}
                </h2>
                <p className="font-body text-body-md text-purple-light mt-xs">
                  {data?.nextPayout?.periodLabel || 'Matches Admin Finance ledger.'}
                </p>
                {data?.nextPayout?.status === 'SCHEDULED' && (
                  <p className="font-label text-label-sm text-purple-light/90 mt-micro tabular-nums">
                    Current ledger net payable: {formatInrRaw(data?.kpis?.netPayableInr ?? 0)}
                  </p>
                )}
                <p className="font-label text-label-sm text-purple-light/80 mt-xs">
                  {data?.organizerProfile?.bankAccountLast4
                    ? `${data.organizerProfile.bankName || 'Bank'} •••• ${data.organizerProfile.bankAccountLast4}`
                    : 'Bank account not linked yet — complete KYC'}
                </p>
              </div>
              <Link
                to="/organizer/payouts"
                className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md inline-flex items-center justify-center hover:brightness-110 transition"
              >
                View Settlement Breakup
              </Link>
            </section>
          </div>

          {/* Events & Recent Confirmed Bookings */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-lg">
            <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-title-md text-main-text">
                  Your Events ({data?.events.length || 0})
                </h2>
                <Link
                  to="/organizer/create-event"
                  className="font-label text-label-md text-electric-purple hover:underline"
                >
                  + Create Event
                </Link>
              </div>
              {!data?.events || data.events.length === 0 ? (
                <div className="p-md rounded-md bg-page-bg border border-border-line text-center flex flex-col items-center gap-xs">
                  <p className="font-title text-label-lg text-main-text">No events created yet</p>
                  <p className="font-body text-label-md text-muted-text">
                    Launch your first event wizard to configure venues, tiers, and refund policies.
                  </p>
                  <Link
                    to="/organizer/create-event"
                    className="min-h-[40px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-sm inline-flex items-center mt-micro"
                  >
                    Create Your First Event
                  </Link>
                </div>
              ) : (
                data.events.slice(0, 6).map((ev) => (
                  <div
                    key={ev._id}
                    className="p-sm rounded-md bg-page-bg border border-border-line flex flex-wrap items-center justify-between gap-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-title text-label-lg text-main-text truncate">{ev.title}</p>
                      <p className="font-body text-label-sm text-muted-text">
                        {ev.dateDisplay} • {ev.city}
                      </p>
                    </div>
                    <div className="flex items-center gap-xs shrink-0">
                      <StatusPill
                        label={ev.status}
                        tone={
                          ev.status === 'LIVE'
                            ? 'success'
                            : ev.status === 'CHANGES_REQUESTED' || ev.status === 'REJECTED'
                              ? 'error'
                              : 'warning'
                        }
                      />
                      <Link
                        to={`/organizer/create-event?edit=${ev._id}`}
                        className="font-label text-label-sm text-electric-purple hover:underline"
                      >
                        Edit
                      </Link>
                      {ev.status === 'LIVE' && (
                        <Link
                          to={`/events/${ev.slug}`}
                          className="font-label text-label-sm text-main-text hover:underline"
                        >
                          View
                        </Link>
                      )}
                    </div>
                  </div>
                ))
              )}
            </section>

            <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-title-md text-main-text">
                  Recent Confirmed Orders
                </h2>
                <Link
                  to="/organizer/attendees"
                  className="font-label text-label-md text-electric-purple hover:underline"
                >
                  All attendees →
                </Link>
              </div>
              {!data?.recentBookings || data.recentBookings.length === 0 ? (
                <div className="p-md rounded-md bg-page-bg border border-border-line text-center">
                  <p className="font-title text-label-lg text-main-text">No confirmed orders yet</p>
                  <p className="font-body text-label-md text-muted-text mt-micro">
                    Confirmed attendee bookings will appear here in real time.
                  </p>
                </div>
              ) : (
                data.recentBookings.slice(0, 5).map((b) => (
                  <div
                    key={b.id}
                    className="p-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-label text-label-lg text-main-text truncate">
                        {b.attendeeName} ({b.bookingCode})
                      </p>
                      <p className="font-body text-label-sm text-muted-text truncate">
                        {b.eventTitle}
                      </p>
                    </div>
                    <span className="font-price text-price-md text-main-text tabular-nums shrink-0">
                      {formatInrRaw(b.subtotalInr ?? b.totalInr)}
                    </span>
                  </div>
                ))
              )}
            </section>
          </div>
        </>
      )}
    </OrganizerLayout>
  );
}
