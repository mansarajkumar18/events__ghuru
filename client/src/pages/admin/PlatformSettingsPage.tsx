import { useEffect, useState } from 'react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatInrRaw } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';
import { ErrorRetry } from '../../components/ui/StateViews';
import { useAuth } from '../../context/AuthContext';

interface CityItem {
  name: string;
  slug?: string;
  image?: string;
  displayOrder?: number;
  launchState?: 'LIVE' | 'COMING_SOON' | 'HIDDEN';
  eventCount: number;
  active: boolean;
}

interface CategoryItem {
  name: string;
  slug?: string;
  icon?: string;
  image?: string;
  displayOrder?: number;
  launchState?: 'LIVE' | 'COMING_SOON' | 'HIDDEN';
  count: number;
  active: boolean;
}

interface BannerItem {
  slot: string;
  title?: string;
  eventTitle: string;
  eventId?: string;
  targetType?: 'EVENT' | 'CATEGORY' | 'SEARCH';
  targetValue?: string;
  imageUrl?: string;
  city: string;
  category?: string;
  audience?: 'ALL' | 'NEW' | 'RETURNING';
  startAt?: string;
  endAt?: string;
  displayOrder?: number;
  active: boolean;
}

interface NotificationTemplateItem {
  key: string;
  name: string;
  channel: 'EMAIL' | 'SMS' | 'WHATSAPP' | 'PUSH';
  subject?: string;
  body: string;
  variables?: string[];
  active: boolean;
}

interface CmsPageItem {
  slug: string;
  title: string;
  body: string;
  updatedAt?: string;
}

interface PlatformConfigDoc {
  version?: number;
  commissionPercent: number;
  convenienceFeePercent: number;
  gstPercent: number;
  highValueRefundThresholdInr?: number;
  pricingEffectiveFrom?: string;
  categoryCommissions?: Array<{ category: string; commissionPercent: number }>;
  activeCities: CityItem[];
  activeCategories: CategoryItem[];
  featuredBannerSlots: BannerItem[];
  notificationTemplates?: NotificationTemplateItem[];
  cmsPages?: CmsPageItem[];
  announcementBar?: {
    active: boolean;
    text: string;
    linkLabel?: string;
    linkUrl?: string;
    startAt?: string;
    endAt?: string;
  };
  featureFlags?: {
    verifiedReviewsOnly: boolean;
    allowWalletRefunds: boolean;
    autoModerationFilter: boolean;
    strictKycPaidEvents: boolean;
    bannerAttributionTracking: boolean;
    excludeDemoData?: boolean;
    ownerComplianceSignedOff?: boolean;
  };
  maintenanceMode?: {
    enabled: boolean;
    message: string;
    allowAdminBypass: boolean;
  };
  adminRoles: Array<{ role: string; members: number; permissions: string[] }>;
}

interface SettingsVersionDoc {
  _id: string;
  version: number;
  changedByName: string;
  changedByEmail: string;
  reason: string;
  summary: string;
  createdAt: string;
}

interface CouponDoc {
  id: string;
  code: string;
  discountType: 'PERCENT' | 'FLAT';
  discountValue: number;
  maxDiscountInr: number | null;
  minOrderInr: number;
  usageLimit: number;
  perUserLimit: number;
  usedCount: number;
  applicableCategory: string | null;
  active: boolean;
  expiresAt: string | null;
}

export function PlatformSettingsPage() {
  const { user } = useAuth();
  const perms = user?.permissions || [];
  const canHighImpact = perms.includes('*') || perms.includes('HIGH_IMPACT_SETTINGS');

  const [tab, setTab] = useState<
    'pricing' | 'cities' | 'banners' | 'coupons' | 'templates' | 'flags'
  >('pricing');
  const [config, setConfig] = useState<PlatformConfigDoc | null>(null);
  const [versions, setVersions] = useState<SettingsVersionDoc[]>([]);
  const [coupons, setCoupons] = useState<CouponDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Pricing state
  const [commission, setCommission] = useState(8);
  const [convFee, setConvFee] = useState(6.5);
  const [gst, setGst] = useState(18);
  const [refundThreshold, setRefundThreshold] = useState(5000);
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [catCommissions, setCatCommissions] = useState<
    Array<{ category: string; commissionPercent: number }>
  >([]);
  const [pricingReason, setPricingReason] = useState('');
  const [feePreview, setFeePreview] = useState<{
    sampleSubtotalInr: number;
    currentSnap: { commissionInr: number; convenienceFeeInr: number; gstInr: number; totalBeforeDiscountInr: number };
    proposedSnap: { commissionInr: number; convenienceFeeInr: number; gstInr: number; totalBeforeDiscountInr: number };
  } | null>(null);

  // Cities / Categories editor state
  const [newCityName, setNewCityName] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [impactNotice, setImpactNotice] = useState<{
    kind: 'CITY' | 'CATEGORY';
    name: string;
    liveEvents: number;
    confirmedBookings: number;
    warning: string;
  } | null>(null);

  // Banners & Announcement state
  const [bannerSlot, setBannerSlot] = useState('');
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerCity, setBannerCity] = useState('All');
  const [bannerAudience, setBannerAudience] = useState<'ALL' | 'NEW' | 'RETURNING'>('ALL');
  const [bannerTargetType, setBannerTargetType] = useState<'EVENT' | 'CATEGORY' | 'SEARCH'>('EVENT');
  const [bannerTargetVal, setBannerTargetVal] = useState('');
  const [bannerStart, setBannerStart] = useState('');
  const [bannerEnd, setBannerEnd] = useState('');

  // Coupons state
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newCouponType, setNewCouponType] = useState<'PERCENT' | 'FLAT'>('PERCENT');
  const [newCouponVal, setNewCouponVal] = useState(15);
  const [newCouponMaxDisc, setNewCouponMaxDisc] = useState(300);
  const [newCouponPerUser, setNewCouponPerUser] = useState(1);
  const [newCouponCat, setNewCouponCat] = useState('');

  // Templates & CMS preview
  const [templates, setTemplates] = useState<NotificationTemplateItem[]>([]);
  const [cmsPages, setCmsPages] = useState<CmsPageItem[]>([]);
  const [previewSampleName, setPreviewSampleName] = useState('Aarav Sharma');

  // Maintenance & Rollback
  const [maintenanceReason, setMaintenanceReason] = useState('');
  const [rollbackReason, setRollbackReason] = useState('');
  const [saved, setSaved] = useState('');
  const [actionError, setActionError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        config: PlatformConfigDoc | null;
        versions?: SettingsVersionDoc[];
        coupons?: CouponDoc[];
      }>('/admin/settings');
      if (res.config) {
        setConfig(res.config);
        setCommission(res.config.commissionPercent);
        setConvFee(res.config.convenienceFeePercent);
        setGst(res.config.gstPercent);
        setRefundThreshold(res.config.highValueRefundThresholdInr ?? 5000);
        setCatCommissions(res.config.categoryCommissions || []);
        setTemplates(
          res.config.notificationTemplates?.length
            ? res.config.notificationTemplates
            : [
                {
                  key: 'BOOKING_CONFIRM',
                  name: 'Booking Confirmation',
                  channel: 'EMAIL',
                  subject: 'Confirmed: Your tickets for {{eventTitle}}',
                  body: 'Hi {{name}}, booking {{bookingCode}} for {{eventTitle}} is confirmed. Present QR at gate.',
                  variables: ['name', 'bookingCode', 'eventTitle'],
                  active: true,
                },
              ]
        );
        setCmsPages(
          res.config.cmsPages?.length
            ? res.config.cmsPages
            : [
                {
                  slug: 'refund-policy',
                  title: 'Cancellation & Refund Policy',
                  body: 'Cancellations 24h+ before showtime or cancelled events qualify for full refund.',
                },
              ]
        );
      }
      setVersions(res.versions || []);
      setCoupons(res.coupons || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const savePatch = async (payload: Record<string, unknown>, okMessage: string) => {
    setSaved('');
    setActionError('');
    try {
      await apiFetch<{ config: PlatformConfigDoc }>('/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSaved(okMessage);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update settings');
    }
  };

  const previewFees = async () => {
    setActionError('');
    try {
      const res = await apiFetch<NonNullable<typeof feePreview>>('/admin/settings/impact-preview', {
        method: 'POST',
        body: JSON.stringify({
          commissionPercent: commission,
          convenienceFeePercent: convFee,
          gstPercent: gst,
        }),
      });
      setFeePreview(res);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Preview failed');
    }
  };

  const saveFees = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pricingReason.trim()) {
      setActionError('Enter an audit reason before saving pricing/fee changes.');
      return;
    }
    await savePatch(
      {
        commissionPercent: commission,
        convenienceFeePercent: convFee,
        gstPercent: gst,
        highValueRefundThresholdInr: refundThreshold,
        pricingEffectiveFrom: effectiveFrom || undefined,
        categoryCommissions: catCommissions,
        reason: pricingReason.trim(),
      },
      'Effective-dated pricing rules updated (applies to new orders only; past bookings remain unchanged).'
    );
    setPricingReason('');
  };

  const inspectDeactivationImpact = async (kind: 'CITY' | 'CATEGORY', name: string) => {
    try {
      const res = await apiFetch<{ impact: NonNullable<typeof impactNotice> }>(
        '/admin/settings/impact-preview',
        {
          method: 'POST',
          body: JSON.stringify({ kind, name }),
        }
      );
      setImpactNotice(res.impact);
    } catch {
      // ignore
    }
  };

  const toggleCityState = async (idx: number, nextState: 'LIVE' | 'COMING_SOON' | 'HIDDEN') => {
    if (!config) return;
    const item = config.activeCities[idx];
    if (nextState === 'HIDDEN') {
      await inspectDeactivationImpact('CITY', item.name);
    }
    const nextCities = config.activeCities.map((c, i) =>
      i === idx ? { ...c, launchState: nextState, active: nextState !== 'HIDDEN' } : c
    );
    await savePatch(
      { activeCities: nextCities, reason: `Set city ${item.name} launchState=${nextState}` },
      `City ${item.name} updated to ${nextState}.`
    );
  };

  const toggleCategoryState = async (idx: number, nextState: 'LIVE' | 'COMING_SOON' | 'HIDDEN') => {
    if (!config) return;
    const item = config.activeCategories[idx];
    if (nextState === 'HIDDEN') {
      await inspectDeactivationImpact('CATEGORY', item.name);
    }
    const nextCats = config.activeCategories.map((c, i) =>
      i === idx ? { ...c, launchState: nextState, active: nextState !== 'HIDDEN' } : c
    );
    await savePatch(
      { activeCategories: nextCats, reason: `Set category ${item.name} launchState=${nextState}` },
      `Category ${item.name} updated to ${nextState}.`
    );
  };

  const addCity = async () => {
    if (!config || !newCityName.trim()) return;
    const name = newCityName.trim();
    const next = [
      ...config.activeCities,
      {
        name,
        slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        displayOrder: config.activeCities.length + 1,
        launchState: 'LIVE' as const,
        eventCount: 0,
        active: true,
      },
    ];
    setNewCityName('');
    await savePatch({ activeCities: next, reason: `Added city ${name}` }, `City ${name} added.`);
  };

  const addCategory = async () => {
    if (!config || !newCatName.trim()) return;
    const name = newCatName.trim();
    const next = [
      ...config.activeCategories,
      {
        name,
        slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        icon: 'sparkles',
        displayOrder: config.activeCategories.length + 1,
        launchState: 'LIVE' as const,
        count: 0,
        active: true,
      },
    ];
    setNewCatName('');
    await savePatch(
      { activeCategories: next, reason: `Added category ${name}` },
      `Category ${name} added.`
    );
  };

  const addBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config || !bannerSlot.trim() || !bannerTitle.trim()) return;
    const nextBanners: BannerItem[] = [
      ...config.featuredBannerSlots,
      {
        slot: bannerSlot.trim(),
        title: bannerTitle.trim(),
        eventTitle: bannerTitle.trim(),
        city: bannerCity,
        audience: bannerAudience,
        targetType: bannerTargetType,
        targetValue: bannerTargetVal.trim() || undefined,
        startAt: bannerStart || undefined,
        endAt: bannerEnd || undefined,
        displayOrder: config.featuredBannerSlots.length + 1,
        active: true,
      },
    ];
    setBannerSlot('');
    setBannerTitle('');
    await savePatch(
      { featuredBannerSlots: nextBanners, reason: `Created scheduled banner ${bannerSlot}` },
      'Banner scheduled and published.'
    );
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved('');
    setActionError('');
    try {
      await apiFetch('/admin/settings/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code: newCouponCode,
          discountType: newCouponType,
          discountValue: newCouponVal,
          maxDiscountInr: newCouponType === 'PERCENT' ? newCouponMaxDisc : undefined,
          perUserLimit: newCouponPerUser,
          applicableCategory: newCouponCat || undefined,
        }),
      });
      setNewCouponCode('');
      setSaved('Coupon created and audit-logged.');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create coupon');
    }
  };

  const toggleCoupon = async (c: CouponDoc) => {
    await apiFetch(`/admin/settings/coupons/${c.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !c.active }),
    });
    await load();
  };

  const handleRollback = async (versionId: string, verNum: number) => {
    if (!rollbackReason.trim()) {
      setActionError('Enter a rollback reason before reverting settings.');
      return;
    }
    setActionError('');
    try {
      await apiFetch(`/admin/settings/rollback/${versionId}`, {
        method: 'POST',
        body: JSON.stringify({ reason: rollbackReason.trim() }),
      });
      setRollbackReason('');
      setSaved(`Rolled back platform settings cleanly to v${verNum}.`);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Rollback failed');
    }
  };

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-s">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">Platform Configuration</h1>
          <p className="font-body text-body-md text-muted-text">
            Effective-dated pricing, cities/categories, scheduled banners, coupons, templates, and safe rollback.
          </p>
        </div>
        {config && (
          <StatusPill label={`Config v${config.version ?? 1}`} tone="purple" />
        )}
      </div>

      {saved && (
        <p className="p-sm rounded-md bg-success/15 text-main-text font-label text-label-md">{saved}</p>
      )}
      {actionError && (
        <p className="p-sm rounded-md bg-error/15 text-error font-label text-label-md">{actionError}</p>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-xs border-b border-border-line pb-xs">
        {(
          [
            ['pricing', 'Pricing & Fees'],
            ['cities', 'Cities & Categories'],
            ['banners', 'Banners & Announcements'],
            ['coupons', 'Coupons & Offers'],
            ['templates', 'Templates & CMS'],
            ['flags', 'Flags, Maintenance & Rollback'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-m py-micro rounded-pill font-label text-label-sm ${
              tab === k
                ? 'bg-electric-purple text-white'
                : 'bg-card-surface border border-border-line text-muted-text'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-48 bg-card-surface border border-border-line rounded-lg animate-pulse" />
      ) : error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : config ? (
        <>
          {tab === 'pricing' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg">
              <form
                onSubmit={saveFees}
                className="lg:col-span-6 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md"
              >
                <h2 className="font-headline text-title-md text-main-text">
                  Commission &amp; Convenience Fee
                </h2>
                <label className="flex flex-col gap-micro">
                  <span className="font-label text-label-md">Global Organizer Commission (%)</span>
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
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-s">
                  <label className="flex flex-col gap-micro text-xs">
                    <span className="font-label">High-Value Refund Threshold (₹)</span>
                    <input
                      type="number"
                      value={refundThreshold}
                      onChange={(e) => setRefundThreshold(Number(e.target.value))}
                      className="h-10 px-xs rounded-md border border-border-line"
                    />
                  </label>
                  <label className="flex flex-col gap-micro text-xs">
                    <span className="font-label">Effective From</span>
                    <input
                      type="datetime-local"
                      value={effectiveFrom}
                      onChange={(e) => setEffectiveFrom(e.target.value)}
                      className="h-10 px-xs rounded-md border border-border-line"
                    />
                  </label>
                </div>
                <input
                  value={pricingReason}
                  onChange={(e) => setPricingReason(e.target.value)}
                  placeholder="Mandatory audit reason (new orders only; past bookings untouched)..."
                  className="h-10 px-sm rounded-md border border-border-line text-sm"
                />
                <div className="flex flex-wrap gap-xs">
                  <button
                    type="button"
                    onClick={previewFees}
                    className="min-h-[44px] px-md rounded-md border border-electric-purple text-electric-purple font-label text-label-md"
                  >
                    Preview ₹1,000 Impact
                  </button>
                  <button
                    type="submit"
                    disabled={!canHighImpact}
                    className="min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg w-fit disabled:opacity-50"
                  >
                    Save Configuration
                  </button>
                </div>
                {!canHighImpact && (
                  <p className="text-xs text-error">
                    Requires HIGH_IMPACT_SETTINGS senior permission to modify pricing.
                  </p>
                )}
              </form>

              <div className="lg:col-span-6 space-y-md text-xs">
                {feePreview && (
                  <section className="bg-card-surface border border-electric-purple/40 rounded-lg p-lg space-y-xs">
                    <h3 className="font-heading text-sm">Sample Order Impact (₹1,000 Ticket)</h3>
                    <div className="grid grid-cols-2 gap-s">
                      <div className="p-s rounded bg-page-bg">
                        <strong>Current</strong>
                        <p>Commission: {formatInrRaw(feePreview.currentSnap.commissionInr)}</p>
                        <p>Buyer Total: {formatInrRaw(feePreview.currentSnap.totalBeforeDiscountInr)}</p>
                      </div>
                      <div className="p-s rounded bg-purple-light/40">
                        <strong>Proposed</strong>
                        <p>Commission: {formatInrRaw(feePreview.proposedSnap.commissionInr)}</p>
                        <p>Buyer Total: {formatInrRaw(feePreview.proposedSnap.totalBeforeDiscountInr)}</p>
                      </div>
                    </div>
                  </section>
                )}

                <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s">
                  <h3 className="font-heading text-sm">Per-Category Commission Overrides</h3>
                  {catCommissions.map((cc, idx) => (
                    <div key={`${cc.category}-${idx}`} className="flex gap-xs items-center">
                      <input
                        value={cc.category}
                        onChange={(e) =>
                          setCatCommissions((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, category: e.target.value } : row))
                          )
                        }
                        className="flex-1 h-9 px-xs rounded border border-border-line"
                      />
                      <input
                        type="number"
                        step="0.5"
                        value={cc.commissionPercent}
                        onChange={(e) =>
                          setCatCommissions((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, commissionPercent: Number(e.target.value) } : row
                            )
                          )
                        }
                        className="w-24 h-9 px-xs rounded border border-border-line"
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setCatCommissions((prev) => [...prev, { category: 'Sports', commissionPercent: 10 }])
                    }
                    className="px-s py-micro rounded-pill border border-border-line"
                  >
                    + Add Category Override
                  </button>
                </section>
              </div>
            </div>
          )}

          {tab === 'cities' && (
            <div className="space-y-m text-xs">
              {impactNotice && (
                <div className="p-s rounded-lg bg-warning/15 border border-warning/40 text-main-text">
                  <strong>Deactivation Impact ({impactNotice.name}):</strong> {impactNotice.warning}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-m">
                <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s">
                  <h2 className="font-headline text-title-md text-main-text">Active Cities</h2>
                  <div className="flex gap-xs">
                    <input
                      value={newCityName}
                      onChange={(e) => setNewCityName(e.target.value)}
                      placeholder="New city name..."
                      className="flex-1 h-9 px-xs rounded border border-border-line bg-page-bg"
                    />
                    <button
                      type="button"
                      onClick={addCity}
                      className="px-s py-micro rounded-pill bg-electric-purple text-white font-label"
                    >
                      Add City
                    </button>
                  </div>
                  <div className="space-y-xs">
                    {config.activeCities.map((c, idx) => (
                      <div
                        key={c.name}
                        className="flex items-center justify-between gap-xs p-xs rounded bg-page-bg border border-border-line"
                      >
                        <div>
                          <strong>{c.name}</strong> ({c.eventCount} events) •{' '}
                          <span className="text-muted-text">{c.launchState || (c.active ? 'LIVE' : 'HIDDEN')}</span>
                        </div>
                        <div className="flex gap-micro">
                          {(['LIVE', 'COMING_SOON', 'HIDDEN'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => toggleCityState(idx, st)}
                              className={`px-xs py-micro rounded border ${
                                (c.launchState || (c.active ? 'LIVE' : 'HIDDEN')) === st
                                  ? 'bg-deep-navy text-white'
                                  : 'bg-white text-muted-text'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s">
                  <h2 className="font-headline text-title-md text-main-text">Active Categories</h2>
                  <div className="flex gap-xs">
                    <input
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      placeholder="New category name..."
                      className="flex-1 h-9 px-xs rounded border border-border-line bg-page-bg"
                    />
                    <button
                      type="button"
                      onClick={addCategory}
                      className="px-s py-micro rounded-pill bg-electric-purple text-white font-label"
                    >
                      Add Category
                    </button>
                  </div>
                  <div className="space-y-xs">
                    {config.activeCategories.map((cat, idx) => (
                      <div
                        key={cat.name}
                        className="flex items-center justify-between gap-xs p-xs rounded bg-page-bg border border-border-line"
                      >
                        <div>
                          <strong>{cat.name}</strong> ({cat.count}) •{' '}
                          <span className="text-muted-text">
                            {cat.launchState || (cat.active ? 'LIVE' : 'HIDDEN')}
                          </span>
                        </div>
                        <div className="flex gap-micro">
                          {(['LIVE', 'COMING_SOON', 'HIDDEN'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => toggleCategoryState(idx, st)}
                              className={`px-xs py-micro rounded border ${
                                (cat.launchState || (cat.active ? 'LIVE' : 'HIDDEN')) === st
                                  ? 'bg-deep-navy text-white'
                                  : 'bg-white text-muted-text'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}

          {tab === 'banners' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-m text-xs">
              <form
                onSubmit={addBanner}
                className="lg:col-span-6 bg-card-surface border border-border-line rounded-lg p-lg space-y-s"
              >
                <h2 className="font-headline text-title-md text-main-text">
                  Create / Schedule Featured Banner
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs">
                  <input
                    required
                    value={bannerSlot}
                    onChange={(e) => setBannerSlot(e.target.value)}
                    placeholder="Slot key (e.g. HERO_TOP_2)"
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <input
                    required
                    value={bannerTitle}
                    onChange={(e) => setBannerTitle(e.target.value)}
                    placeholder="Headline / Event title"
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <select
                    value={bannerCity}
                    onChange={(e) => setBannerCity(e.target.value)}
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  >
                    <option value="All">Target City: All</option>
                    {config.activeCities.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={bannerAudience}
                    onChange={(e) =>
                      setBannerAudience(e.target.value as 'ALL' | 'NEW' | 'RETURNING')
                    }
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  >
                    <option value="ALL">Audience: All Users</option>
                    <option value="NEW">New Users Only</option>
                    <option value="RETURNING">Returning Buyers</option>
                  </select>
                  <select
                    value={bannerTargetType}
                    onChange={(e) =>
                      setBannerTargetType(e.target.value as 'EVENT' | 'CATEGORY' | 'SEARCH')
                    }
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  >
                    <option value="EVENT">Links to Event</option>
                    <option value="CATEGORY">Links to Category</option>
                    <option value="SEARCH">Links to Search</option>
                  </select>
                  <input
                    value={bannerTargetVal}
                    onChange={(e) => setBannerTargetVal(e.target.value)}
                    placeholder="Target slug / query..."
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <input
                    type="datetime-local"
                    value={bannerStart}
                    onChange={(e) => setBannerStart(e.target.value)}
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <input
                    type="datetime-local"
                    value={bannerEnd}
                    onChange={(e) => setBannerEnd(e.target.value)}
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                </div>
                <button
                  type="submit"
                  className="px-m py-micro rounded-pill bg-electric-purple text-white font-label"
                >
                  Schedule Banner
                </button>
              </form>

              <section className="lg:col-span-6 bg-card-surface border border-border-line rounded-lg p-lg space-y-s">
                <h2 className="font-headline text-title-md text-main-text">
                  Homepage Featured Banner Slots ({config.featuredBannerSlots.length})
                </h2>
                {config.featuredBannerSlots.map((slot) => (
                  <div
                    key={slot.slot}
                    className="p-sm rounded-md bg-page-bg border border-border-line flex justify-between items-center"
                  >
                    <div>
                      <p className="font-label text-label-sm uppercase text-electric-purple">
                        {slot.slot} • {slot.audience || 'ALL'}
                      </p>
                      <p className="font-title text-label-lg">{slot.title || slot.eventTitle}</p>
                    </div>
                    <span className="font-label text-label-sm text-muted-text">{slot.city}</span>
                  </div>
                ))}
              </section>
            </div>
          )}

          {tab === 'coupons' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-m text-xs">
              <form
                onSubmit={handleCreateCoupon}
                className="lg:col-span-5 bg-card-surface border border-border-line rounded-lg p-lg space-y-s"
              >
                <h2 className="font-headline text-title-md text-main-text">Create Promo Coupon</h2>
                <input
                  required
                  value={newCouponCode}
                  onChange={(e) => setNewCouponCode(e.target.value.toUpperCase())}
                  placeholder="CODE (e.g. FEST20)"
                  className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                />
                <div className="grid grid-cols-2 gap-xs">
                  <select
                    value={newCouponType}
                    onChange={(e) => setNewCouponType(e.target.value as 'PERCENT' | 'FLAT')}
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  >
                    <option value="PERCENT">Percent Off (%)</option>
                    <option value="FLAT">Flat INR Off (₹)</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={newCouponVal}
                    onChange={(e) => setNewCouponVal(Number(e.target.value))}
                    placeholder="Value"
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <input
                    type="number"
                    value={newCouponMaxDisc}
                    onChange={(e) => setNewCouponMaxDisc(Number(e.target.value))}
                    placeholder="Max discount cap ₹"
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <input
                    type="number"
                    min={1}
                    value={newCouponPerUser}
                    onChange={(e) => setNewCouponPerUser(Number(e.target.value))}
                    placeholder="Per-user limit"
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                </div>
                <input
                  value={newCouponCat}
                  onChange={(e) => setNewCouponCat(e.target.value)}
                  placeholder="Applicable category (optional)"
                  className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                />
                <button
                  type="submit"
                  className="px-m py-micro rounded-pill bg-electric-purple text-white font-label"
                >
                  Create Coupon
                </button>
              </form>

              <section className="lg:col-span-7 bg-card-surface border border-border-line rounded-lg p-lg space-y-xs">
                <h2 className="font-headline text-title-md text-main-text">
                  Coupons &amp; Abuse Controls ({coupons.length})
                </h2>
                {coupons.map((c) => (
                  <div
                    key={c.id}
                    className="p-s rounded bg-page-bg border border-border-line flex flex-wrap justify-between items-center gap-xs"
                  >
                    <div>
                      <strong className="text-electric-purple">{c.code}</strong> •{' '}
                      {c.discountType === 'PERCENT' ? `${c.discountValue}%` : formatInrRaw(c.discountValue)} •{' '}
                      Used {c.usedCount}/{c.usageLimit} (Max {c.perUserLimit}/user)
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleCoupon(c)}
                      className="px-s py-micro rounded-pill border border-border-line bg-white"
                    >
                      {c.active ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                ))}
              </section>
            </div>
          )}

          {tab === 'templates' && (
            <div className="space-y-m text-xs">
              <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s">
                <div className="flex justify-between items-center">
                  <h2 className="font-headline text-title-md text-main-text">Notification Templates</h2>
                  <input
                    value={previewSampleName}
                    onChange={(e) => setPreviewSampleName(e.target.value)}
                    placeholder="Preview customer name"
                    className="h-8 px-xs rounded border border-border-line bg-page-bg"
                  />
                </div>
                {templates.map((t, idx) => (
                  <div key={t.key} className="p-s rounded bg-page-bg border border-border-line space-y-xs">
                    <div className="flex justify-between">
                      <strong>
                        {t.name} ({t.channel})
                      </strong>
                    </div>
                    <textarea
                      rows={2}
                      value={t.body}
                      onChange={(e) =>
                        setTemplates((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, body: e.target.value } : row))
                        )
                      }
                      className="w-full p-xs rounded border border-border-line bg-white"
                    />
                    <p className="text-muted-text">
                      <strong>Preview:</strong>{' '}
                      {t.body
                        .replace(/\{\{name\}\}/g, previewSampleName)
                        .replace(/\{\{bookingCode\}\}/g, 'EG-XXXXXX')
                        .replace(/\{\{eventTitle\}\}/g, 'Anirudh Live')}
                    </p>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    savePatch(
                      { notificationTemplates: templates, cmsPages, reason: 'Updated templates & CMS pages' },
                      'Templates & CMS pages saved.'
                    )
                  }
                  className="px-m py-micro rounded-pill bg-electric-purple text-white font-label"
                >
                  Save Templates &amp; CMS
                </button>
              </section>
            </div>
          )}

          {tab === 'flags' && (
            <div className="space-y-m text-xs">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-m">
                <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s">
                  <h2 className="font-headline text-title-md text-main-text">
                    Maintenance Mode &amp; Feature Flags
                  </h2>
                  <div className="space-y-xs p-s rounded bg-page-bg border border-border-line">
                    <label className="flex items-start gap-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(config.featureFlags?.excludeDemoData)}
                        onChange={(e) =>
                          savePatch(
                            {
                              featureFlags: { excludeDemoData: e.target.checked },
                              reason: `Toggled excludeDemoData=${e.target.checked}`,
                            },
                            `Demo/Seed Data Exclusion ${e.target.checked ? 'ENABLED (Strict Production Mode)' : 'DISABLED (Demo Showcase Visible)'}.`
                          )
                        }
                      />
                      <span>
                        <strong className="text-main-text block">
                          Exclude Demo / Seed Data Across All Surfaces
                        </strong>
                        <span className="text-muted-text">
                          Hides seeded showcase events, ratings, sample orders, and test transactions from customer catalog, organizer dashboard, and admin KPIs.
                        </span>
                      </span>
                    </label>
                    <label className="flex items-start gap-xs cursor-pointer pt-xs border-t border-border-line">
                      <input
                        type="checkbox"
                        checked={Boolean(config.featureFlags?.ownerComplianceSignedOff)}
                        onChange={(e) =>
                          savePatch(
                            {
                              featureFlags: { ownerComplianceSignedOff: e.target.checked },
                              reason: `Updated ownerComplianceSignedOff=${e.target.checked}`,
                            },
                            `Owner Legal & Inbox Sign-Off ${e.target.checked ? 'marked verified' : 'marked pending'}.`
                          )
                        }
                      />
                      <span>
                        <strong className="text-main-text block">
                          Owner Legal Entity &amp; Support Inbox Sign-Off
                        </strong>
                        <span className="text-muted-text">
                          Internal pre-launch compliance gate: verify registered legal entity name, CIN/LLPIN, Grievance Officer address, and live support@ / grievance@eventghuru.in inboxes.
                        </span>
                      </span>
                    </label>
                  </div>
                  <div className="p-s rounded bg-error/5 border border-error/30 space-y-xs">
                    <label className="flex items-center gap-xs font-semibold text-error">
                      <input
                        type="checkbox"
                        checked={Boolean(config.maintenanceMode?.enabled)}
                        onChange={(e) => {
                          if (!maintenanceReason.trim()) {
                            setActionError('Enter a reason before toggling Maintenance Mode.');
                            return;
                          }
                          savePatch(
                            {
                              maintenanceMode: {
                                enabled: e.target.checked,
                                message:
                                  config.maintenanceMode?.message ||
                                  'Scheduled maintenance in progress.',
                                allowAdminBypass: true,
                              },
                              reason: maintenanceReason.trim(),
                            },
                            `Maintenance Mode ${e.target.checked ? 'ENABLED' : 'DISABLED'}.`
                          );
                        }}
                      />
                      Enable Customer Maintenance Mode (Admin Bypass Active)
                    </label>
                    <input
                      value={maintenanceReason}
                      onChange={(e) => setMaintenanceReason(e.target.value)}
                      placeholder="Mandatory reason to toggle maintenance mode..."
                      className="w-full h-9 px-xs rounded border border-border-line bg-white"
                    />
                  </div>
                </section>

                <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
                  <h2 className="font-headline text-title-md text-main-text">
                    Admin Roles &amp; Permissions
                  </h2>
                  {(config.adminRoles || []).map((r) => (
                    <div
                      key={r.role}
                      className="flex justify-between items-center py-xs border-b border-border-line last:border-b-0"
                    >
                      <span className="font-label text-label-lg">{r.role}</span>
                      <span className="font-label text-label-sm text-muted-text">
                        {r.members} member(s) • {r.permissions.join(', ')}
                      </span>
                    </div>
                  ))}
                </section>
              </div>

              <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s">
                <h2 className="font-headline text-title-md text-main-text">
                  Settings Version History &amp; Rollback
                </h2>
                <input
                  value={rollbackReason}
                  onChange={(e) => setRollbackReason(e.target.value)}
                  placeholder="Enter audit reason before rolling back to a previous version..."
                  className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                />
                {versions.length === 0 ? (
                  <p className="text-muted-text">No historical snapshots yet — saved changes appear here.</p>
                ) : (
                  <div className="space-y-xs">
                    {versions.map((v) => (
                      <div
                        key={v._id}
                        className="p-s rounded bg-page-bg border border-border-line flex flex-wrap justify-between items-center gap-xs"
                      >
                        <div>
                          <strong>v{v.version}</strong> • {v.changedByName} • {v.reason || v.summary} •{' '}
                          <span className="text-muted-text">{formatDateTime(v.createdAt)}</span>
                        </div>
                        {canHighImpact && v.version !== config.version && (
                          <button
                            type="button"
                            onClick={() => handleRollback(v._id, v.version)}
                            className="px-s py-micro rounded-pill bg-deep-navy text-white font-label"
                          >
                            Rollback to v{v.version}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </>
      ) : null}
    </AdminLayout>
  );
}
