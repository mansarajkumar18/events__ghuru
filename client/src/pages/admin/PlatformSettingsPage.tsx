import { useEffect, useState } from 'react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';

interface PlatformConfigDoc {
  commissionPercent: number;
  convenienceFeePercent: number;
  gstPercent: number;
  activeCities: Array<{ name: string; eventCount: number; active: boolean }>;
  activeCategories: Array<{ name: string; count: number; active: boolean }>;
  featuredBannerSlots: Array<{ slot: string; eventTitle: string; city: string; active: boolean }>;
  adminRoles: Array<{ role: string; members: number; permissions: string[] }>;
}

export function PlatformSettingsPage() {
  const [config, setConfig] = useState<PlatformConfigDoc | null>(null);
  const [commission, setCommission] = useState(8);
  const [convFee, setConvFee] = useState(6.5);
  const [gst, setGst] = useState(18);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    apiFetch<{ config: PlatformConfigDoc }>('/admin/settings')
      .then((res) => {
        if (res.config) {
          setConfig(res.config);
          setCommission(res.config.commissionPercent);
          setConvFee(res.config.convenienceFeePercent);
          setGst(res.config.gstPercent);
        }
      })
      .catch(() => {});
  }, []);

  const saveFees = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ config: PlatformConfigDoc }>('/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        commissionPercent: commission,
        convenienceFeePercent: convFee,
        gstPercent: gst,
      }),
    });
    setConfig(res.config);
    setSaved('Platform settings persisted to MongoDB!');
  };

  return (
    <AdminLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">Platform Configuration</h1>
        <p className="font-body text-body-md text-muted-text">
          Global marketplace commission, convenience fees, active cities, and RBAC roles.
        </p>
      </div>

      {saved && <p className="p-sm rounded-md bg-success/15 text-main-text font-label text-label-md">{saved}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg">
        <form onSubmit={saveFees} className="lg:col-span-6 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
          <h2 className="font-headline text-title-md text-main-text">
            Commission &amp; Convenience Fee
          </h2>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Organizer Commission (%)</span>
            <input
              type="number"
              step="0.5"
              value={commission}
              onChange={(e) => setCommission(Number(e.target.value))}
              className="h-[48px] px-sm rounded-md border border-border-line tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Buyer Convenience Fee (%)</span>
            <input
              type="number"
              step="0.5"
              value={convFee}
              onChange={(e) => setConvFee(Number(e.target.value))}
              className="h-[48px] px-sm rounded-md border border-border-line tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">GST on Convenience Fee (%)</span>
            <input
              type="number"
              step="0.5"
              value={gst}
              onChange={(e) => setGst(Number(e.target.value))}
              className="h-[48px] px-sm rounded-md border border-border-line tabular-nums"
            />
          </label>
          <button type="submit" className="min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg w-fit">
            Save Configuration
          </button>
        </form>

        <div className="lg:col-span-6 flex flex-col gap-md">
          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <h2 className="font-headline text-title-md text-main-text">
              Active Cities &amp; Categories
            </h2>
            <div className="flex flex-wrap gap-xs">
              {(config?.activeCities || []).map((c) => (
                <span key={c.name} className="px-sm py-micro rounded-full bg-deep-navy text-card-surface font-label text-label-sm">
                  {c.name} ({c.eventCount})
                </span>
              ))}
            </div>
            <div className="flex flex-wrap gap-xs pt-xs">
              {(config?.activeCategories || []).map((cat) => (
                <span key={cat.name} className="px-sm py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm">
                  {cat.name}
                </span>
              ))}
            </div>
          </section>

          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <h2 className="font-headline text-title-md text-main-text">
              Homepage Featured Banner Slots
            </h2>
            {(config?.featuredBannerSlots || []).map((slot) => (
              <div key={slot.slot} className="p-sm rounded-md bg-page-bg border border-border-line flex justify-between items-center">
                <div>
                  <p className="font-label text-label-sm uppercase text-electric-purple">{slot.slot}</p>
                  <p className="font-title text-label-lg">{slot.eventTitle}</p>
                </div>
                <span className="font-label text-label-sm text-muted-text">{slot.city}</span>
              </div>
            ))}
          </section>

          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <h2 className="font-headline text-title-md text-main-text">
              Admin Roles &amp; Permissions
            </h2>
            {(config?.adminRoles || []).map((r) => (
              <div key={r.role} className="flex justify-between items-center py-xs border-b border-border-line last:border-b-0">
                <span className="font-label text-label-lg">{r.role}</span>
                <span className="font-label text-label-sm text-muted-text">
                  {r.members} member(s) • {r.permissions.join(', ')}
                </span>
              </div>
            ))}
          </section>
        </div>
      </div>
    </AdminLayout>
  );
}
