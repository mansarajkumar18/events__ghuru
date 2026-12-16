import { useEffect, useState } from 'react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';

interface AnalyticsResp {
  funnel: Array<{ stage: string; count: number; pct: number }>;
  categoryPerformance: Array<{ category: string; events: number; revenueInr: number }>;
}

export function ReportsAnalyticsPage() {
  const [data, setData] = useState<AnalyticsResp | null>(null);

  useEffect(() => {
    apiFetch<AnalyticsResp>('/admin/analytics')
      .then(setData)
      .catch(() => {});
  }, []);

  return (
    <AdminLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">
          Reports &amp; Conversion Analytics
        </h1>
        <p className="font-body text-body-md text-muted-text">
          3-tap booking funnel conversion and live revenue breakdown across event categories.
        </p>
      </div>

      <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
        <h2 className="font-headline text-title-md text-main-text">Booking Conversion Funnel</h2>
        <div className="flex flex-col gap-sm">
          {(data?.funnel || []).map((f) => (
            <div key={f.stage} className="flex flex-col gap-micro">
              <div className="flex justify-between font-label text-label-md">
                <span>{f.stage}</span>
                <span className="tabular-nums">
                  {f.count.toLocaleString('en-IN')} ({f.pct}%)
                </span>
              </div>
              <div className="w-full h-3 rounded-full bg-page-bg overflow-hidden">
                <div
                  style={{ width: `${f.pct}%` }}
                  className="h-full rounded-full bg-gradient-to-r from-electric-purple to-vibrant-orange"
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
        <h2 className="font-headline text-title-md text-main-text">Category Performance</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-md">
          {(data?.categoryPerformance || []).map((c) => (
            <div key={c.category} className="p-md rounded-md bg-page-bg border border-border-line">
              <p className="font-title text-title-md text-main-text">{c.category}</p>
              <p className="font-body text-label-md text-muted-text tabular-nums">
                {c.events} live event(s)
              </p>
              <p className="font-price text-headline-md text-electric-purple mt-xs tabular-nums">
                {formatInrRaw(c.revenueInr)}
              </p>
            </div>
          ))}
        </div>
      </section>
    </AdminLayout>
  );
}
