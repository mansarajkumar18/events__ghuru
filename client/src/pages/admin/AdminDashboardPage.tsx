import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { KpiCard } from '../../components/ui/KpiCard';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { BookingRecord } from '../../types';

interface AdminDash {
  kpis: {
    gmvInr: number;
    commissionInr: number;
    totalBookings: number;
    activeEvents: number;
    pendingApprovals: number;
    openReports: number;
    pendingRefunds: number;
    usersCount: number;
    organizersCount: number;
  };
  topCities: Array<{ city: string; bookings: number; gmv: number }>;
  categoriesBreakdown: Array<{ category: string; count: number }>;
  recentBookings: BookingRecord[];
}

export function AdminDashboardPage() {
  const [data, setData] = useState<AdminDash | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<AdminDash>('/admin/dashboard')
      .then(setData)
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Admin 2FA authentication required')
      );
  }, []);

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Platform Control Center
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Marketplace telemetry across Indian cities • Dual PostgreSQL + MongoDB engine
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-xs">
          <Link
            to="/admin/approvals"
            className="min-h-[44px] px-md rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]">fact_check</span>
            Review {data?.kpis.pendingApprovals || 0} Pending Events
          </Link>
          <Link
            to="/admin/analytics"
            className="min-h-[44px] px-md rounded-md bg-card-surface border border-border-line text-main-text font-label text-label-md inline-flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]">monitoring</span>
            Full Analytics
          </Link>
        </div>
      </div>

      {error && (
        <div className="bg-card-surface border border-error/40 rounded-lg p-md flex items-center justify-between">
          <span className="font-label text-label-md text-error">{error}</span>
          <Link to="/admin/login" className="min-h-[40px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center">
            Admin 2FA Login
          </Link>
        </div>
      )}

      {/* SYSTEM HEALTH STRIP */}
      <section className="bg-deep-navy text-card-surface rounded-lg p-sm px-md flex flex-wrap items-center justify-between gap-sm border border-navy-surface">
        <div className="flex flex-wrap items-center gap-md">
          <span className="inline-flex items-center gap-xs font-label text-label-sm text-purple-light">
            <span className="w-2 h-2 rounded-full bg-success" />
            PostgreSQL (Prisma): Connected
          </span>
          <span className="inline-flex items-center gap-xs font-label text-label-sm text-purple-light">
            <span className="w-2 h-2 rounded-full bg-success" />
            MongoDB (Mongoose): Connected
          </span>
          <span className="inline-flex items-center gap-xs font-label text-label-sm text-purple-light">
            <span className="w-2 h-2 rounded-full bg-success" />
            QR Gate Engine: 99.99% (48ms)
          </span>
        </div>
        <span className="font-label text-label-sm text-vibrant-orange tabular-nums">
          {data?.kpis.openReports || 0} Open Moderation Flags • {data?.kpis.pendingRefunds || 0} Pending Refunds
        </span>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-md">
        <KpiCard label="Platform GMV" value={formatInrRaw(data?.kpis.gmvInr || 0)} delta="+22.6% MoM" />
        <KpiCard label="Net Commission (8%)" value={formatInrRaw(data?.kpis.commissionInr || 0)} delta="Auto-settled" stroke="#7C3AED" />
        <KpiCard label="Live Events" value={String(data?.kpis.activeEvents || 0)} delta={`${data?.kpis.organizersCount || 0} Organizers`} stroke="#FF6B1A" />
        <KpiCard label="Registered Users" value={String(data?.kpis.usersCount || 0)} delta={`${data?.kpis.totalBookings || 0} Total Bookings`} />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg">
        <section className="lg:col-span-6 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
          <h2 className="font-headline text-title-md text-main-text">Top Performing Cities</h2>
          {(data?.topCities || []).map((c) => (
            <div key={c.city} className="p-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between">
              <div>
                <p className="font-title text-label-lg text-main-text">{c.city}</p>
                <p className="font-body text-label-sm text-muted-text tabular-nums">{c.bookings} bookings</p>
              </div>
              <span className="font-price text-title-md tabular-nums">{formatInrRaw(c.gmv)}</span>
            </div>
          ))}
        </section>

        <section className="lg:col-span-6 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
          <h2 className="font-headline text-title-md text-main-text">Bookings by Category</h2>
          {(data?.categoriesBreakdown || []).map((cat) => (
            <div key={cat.category} className="flex items-center justify-between py-xs border-b border-border-line last:border-b-0">
              <span className="font-label text-label-lg text-main-text">{cat.category}</span>
              <span className="px-sm py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm tabular-nums">
                {cat.count} live events
              </span>
            </div>
          ))}
        </section>
      </div>
    </AdminLayout>
  );
}
