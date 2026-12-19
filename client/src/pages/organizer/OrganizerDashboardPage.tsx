import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { KpiCard } from '../../components/ui/KpiCard';
import { StatusPill } from '../../components/ui/StatusPill';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { BookingRecord, EventDoc, OrganizerProfile } from '../../types';

interface DashboardData {
  organizerProfile: OrganizerProfile | null;
  kpis: {
    totalRevenueInr: number;
    ticketsSold: number;
    totalBookings: number;
    checkedInCount: number;
    liveEventsCount: number;
  };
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
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<DashboardData>('/organizer/dashboard')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Sign in as an Organizer to view studio metrics.'));
  }, []);

  const recentBookings = data?.recentBookings ?? [];
  const totalRecentRevenue = recentBookings.reduce((s, b) => s + (b.totalInr || 0), 0);

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Overview — {data?.organizerProfile?.brandName || 'Organizer Studio'}
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Real-time ticket velocity and settlement health across your live events.
          </p>
        </div>
        <div className="flex flex-wrap gap-xs">
          <Link
            to="/organizer/scanner"
            className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]">qr_code_scanner</span>
            Scan Tickets
          </Link>
          <Link
            to="/organizer/attendees"
            className="min-h-[44px] px-md rounded-md bg-card-surface border border-border-line text-main-text font-label text-label-md inline-flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]">campaign</span>
            Send Announcement
          </Link>
        </div>
      </div>

      {error && (
        <div className="bg-card-surface border border-warning/40 rounded-lg p-md flex items-center justify-between">
          <p className="font-label text-label-md text-main-text">{error}</p>
          <Link to="/login" className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md inline-flex items-center hover:brightness-110 transition">
            Login as Organizer
          </Link>
        </div>
      )}

      {/* 4 KPI CARDS */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-md">
        <KpiCard
          label="Total Revenue"
          value={formatInrRaw(data?.kpis.totalRevenueInr || 0)}
          delta={`${data?.kpis.totalBookings || 0} confirmed orders`}
          stroke="#12B76A"
        />
        <KpiCard
          label="Tickets Sold"
          value={String(data?.kpis.ticketsSold || 0)}
          delta="From confirmed bookings"
          stroke="#7C3AED"
        />
        <KpiCard
          label="Total Bookings"
          value={String(data?.kpis.totalBookings || 0)}
          delta={`${data?.kpis.liveEventsCount || 0} Live Events`}
          stroke="#7C3AED"
        />
        <KpiCard
          label="Checked In at Gate"
          value={String(data?.kpis.checkedInCount || 0)}
          delta="Live Gate Telemetry"
          stroke="#FF6B1A"
        />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg">
        {/* Recent Orders Activity */}
        <section className="lg:col-span-8 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-main-text">
              Recent Booking Velocity
            </h2>
            <span className="font-label text-label-sm text-muted-text uppercase tabular-nums">
              {recentBookings.length} Recent Order{recentBookings.length === 1 ? '' : 's'}
            </span>
          </div>
          {recentBookings.length === 0 ? (
            <div className="h-52 rounded-md bg-page-bg border border-border-line flex flex-col items-center justify-center text-center p-md">
              <p className="font-title text-label-lg text-main-text">No bookings recorded yet</p>
              <p className="font-body text-body-md text-muted-text mt-micro">
                Real-time ticket revenue bars appear here as soon as attendees complete orders.
              </p>
            </div>
          ) : (
            <div className="h-52 flex items-end justify-between gap-sm pt-md">
              {recentBookings.slice(0, 7).map((b) => {
                const pct =
                  totalRecentRevenue > 0
                    ? Math.max(12, Math.round(((b.totalInr || 0) / Math.max(...recentBookings.slice(0, 7).map((x) => x.totalInr || 1))) * 100))
                    : 15;
                return (
                  <div key={b.id} className="flex-1 flex flex-col items-center gap-xs h-full justify-end">
                    <span className="font-label text-label-sm text-muted-text tabular-nums">
                      {formatInrRaw(b.totalInr)}
                    </span>
                    <div
                      style={{ height: `${pct}%` }}
                      className="w-full max-w-[44px] rounded-t-md bg-gradient-to-t from-electric-purple to-vibrant-orange transition-all"
                    />
                    <span className="font-label text-label-sm text-muted-text truncate max-w-full">
                      {b.bookingCode}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Next Payout Card */}
        <section className="lg:col-span-4 bg-deep-navy text-card-surface rounded-lg p-lg flex flex-col justify-between gap-md">
          <div>
            <span className="px-xs py-micro rounded-full bg-navy-surface text-purple-light font-label text-label-sm uppercase">
              Settlement Ledger
            </span>
            <h2 className="font-headline text-headline-md mt-sm tabular-nums">
              Next payout: {formatInrRaw(data?.nextPayout?.amountInr ?? 0)}
            </h2>
            <p className="font-body text-body-md text-purple-light mt-xs">
              {data?.organizerProfile?.bankAccountLast4
                ? `${data.organizerProfile.bankName || 'Bank'} •••• ${data.organizerProfile.bankAccountLast4}`
                : 'Bank account not linked yet — complete KYC'}
            </p>
          </div>
          <Link
            to="/organizer/payouts"
            className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md inline-flex items-center justify-center hover:brightness-110 transition"
          >
            View Payout Ledger
          </Link>
        </section>
      </div>

      {/* Upcoming Events & Recent Bookings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-lg">
        <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-main-text">Upcoming Events</h2>
            <Link to="/organizer/create-event" className="font-label text-label-md text-electric-purple hover:underline">
              + Create Event
            </Link>
          </div>
          {(data?.events || []).slice(0, 5).map((ev) => (
            <div key={ev._id} className="p-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-sm">
              <div className="min-w-0">
                <p className="font-title text-label-lg text-main-text truncate">{ev.title}</p>
                <p className="font-body text-label-md text-muted-text">{ev.dateDisplay} • {ev.city}</p>
              </div>
              <StatusPill label={ev.status} tone={ev.status === 'LIVE' ? 'success' : 'warning'} />
            </div>
          ))}
        </section>

        <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-main-text">Recent Bookings</h2>
            <Link to="/organizer/attendees" className="font-label text-label-md text-electric-purple hover:underline">
              All attendees →
            </Link>
          </div>
          {(data?.recentBookings || []).slice(0, 5).map((b) => (
            <div key={b.id} className="p-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-sm">
              <div className="min-w-0">
                <p className="font-label text-label-lg text-main-text truncate">
                  {b.attendeeName} ({b.bookingCode})
                </p>
                <p className="font-body text-label-md text-muted-text truncate">{b.eventTitle}</p>
              </div>
              <span className="font-price text-price-md text-main-text tabular-nums">
                {formatInrRaw(b.totalInr)}
              </span>
            </div>
          ))}
        </section>
      </div>
    </OrganizerLayout>
  );
}
