import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { StatusPill } from '../../components/ui/StatusPill';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { EventDoc } from '../../types';

interface PromoItem {
  id: string;
  code: string;
  eventMongoId?: string | null;
  discountType: 'FLAT' | 'PERCENT';
  discountValue: number;
  usedCount: number;
  usageLimit: number;
  active: boolean;
}

export function TicketPricingPage() {
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [promos, setPromos] = useState<PromoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const [editPriceMap, setEditPriceMap] = useState<Record<string, number>>({});
  const [editCapMap, setEditCapMap] = useState<Record<string, number>>({});

  const [newCode, setNewCode] = useState('');
  const [newType, setNewType] = useState<'FLAT' | 'PERCENT'>('FLAT');
  const [newValue, setNewValue] = useState(150);
  const [newLimit, setNewLimit] = useState(200);
  const [newEventScope, setNewEventScope] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [dash, pr] = await Promise.all([
        apiFetch<{ events: EventDoc[] }>('/organizer/dashboard'),
        apiFetch<{ promos: PromoItem[] }>('/organizer/promos'),
      ]);
      setEvents(dash.events);
      const activeId = selectedEventId || dash.events[0]?._id || '';
      setSelectedEventId(activeId);
      setPromos(pr.promos);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load pricing & promo codes');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const selectedEvent = events.find((e) => e._id === selectedEventId);

  useEffect(() => {
    if (!selectedEvent) return;
    const pMap: Record<string, number> = {};
    const cMap: Record<string, number> = {};
    for (const t of selectedEvent.ticketTiers) {
      pMap[t.tierId] = t.priceInr;
      cMap[t.tierId] = t.capacity;
    }
    setEditPriceMap(pMap);
    setEditCapMap(cMap);
  }, [selectedEventId, selectedEvent]);

  const saveTier = async (tierId: string, overridePrice?: number) => {
    if (!selectedEvent) return;
    setMsg('');
    setError('');
    const nextPrice = Math.max(0, Number(overridePrice ?? editPriceMap[tierId] ?? 0));
    const nextCap = Math.max(1, Number(editCapMap[tierId] ?? 1));
    const target = selectedEvent.ticketTiers.find((t) => t.tierId === tierId);
    if (target && nextCap < target.sold) {
      setError(`Capacity cannot be reduced below ${target.sold} tickets already sold.`);
      return;
    }
    const updatedTiers = selectedEvent.ticketTiers.map((t) =>
      t.tierId === tierId ? { ...t, priceInr: nextPrice, capacity: nextCap } : t
    );
    try {
      const res = await apiFetch<{ returnedForApproval?: boolean }>(
        `/organizer/events/${selectedEvent._id}/pricing`,
        {
          method: 'PATCH',
          body: JSON.stringify({ ticketTiers: updatedTiers }),
        }
      );
      setMsg(
        res.returnedForApproval
          ? 'Tier updated. Because price changed >10% while LIVE, this event returned to Admin Approval.'
          : 'Ticket tier pricing & capacity updated!'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update tier');
    }
  };

  const createPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/organizer/promos', {
        method: 'POST',
        body: JSON.stringify({
          code: newCode,
          discountType: newType,
          discountValue: Number(newValue),
          usageLimit: Number(newLimit),
          eventMongoId: newEventScope || undefined,
        }),
      });
      setNewCode('');
      setMsg('Promo code created!');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create promo code');
    }
  };

  const togglePromo = async (promoId: string, active: boolean) => {
    try {
      await apiFetch(`/organizer/promos/${promoId}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !active }),
      });
      setMsg(!active ? 'Promo code activated.' : 'Promo code paused.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to toggle promo code');
    }
  };

  const highDemandTier = selectedEvent?.ticketTiers.some(
    (t) => t.capacity > 0 && t.sold / t.capacity >= 0.6
  );

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">Tickets &amp; Pricing</h1>
          <p className="font-body text-body-md text-muted-text">
            Manage tier inventory, ticket prices &amp; discount promo codes.
          </p>
        </div>
        {events.length > 0 && (
          <select
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            aria-label="Select event"
            className="h-[44px] px-sm rounded-md border border-border-line bg-card-surface font-label text-label-md max-w-full"
          >
            {events.map((ev) => (
              <option key={ev._id} value={ev._id}>
                {ev.title}
              </option>
            ))}
          </select>
        )}
      </div>

      {msg && (
        <div role="status" className="p-sm rounded-md bg-success/15 text-main-text font-label text-label-md">
          {msg}
        </div>
      )}
      {error && <ErrorRetry message={error} onRetry={load} />}

      {loading ? (
        <CardSkeleton count={2} />
      ) : events.length === 0 ? (
        <EmptyState
          icon="sell"
          title="No events to configure yet"
          message="Create your first event to configure ticket tiers, capacities, and promo codes."
          ctaLabel="Create Event"
          ctaTo="/organizer/create-event"
        />
      ) : (
        <>
          {highDemandTier && (
            <section className="bg-purple-light/60 border border-electric-purple/20 rounded-lg p-md flex items-center gap-sm">
              <span className="material-symbols-outlined text-electric-purple" aria-hidden="true">
                trending_up
              </span>
              <p className="font-label text-label-md text-main-text">
                One or more tiers have crossed 60% sell-through. Large price changes (&gt;10%) on LIVE events trigger re-approval.
              </p>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
            <section className="lg:col-span-7 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
              <div className="flex items-center justify-between gap-xs">
                <h2 className="font-headline text-title-md text-main-text">Ticket Tiers</h2>
                {selectedEvent && (
                  <Link
                    to={`/organizer/create-event?edit=${selectedEvent._id}`}
                    className="font-label text-label-sm text-electric-purple hover:underline"
                  >
                    Edit event details →
                  </Link>
                )}
              </div>
              {(selectedEvent?.ticketTiers || []).map((t) => {
                const rem = Math.max(0, t.capacity - t.sold);
                return (
                  <div
                    key={t.tierId}
                    className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-xs">
                      <div>
                        <p className="font-title text-label-lg text-main-text">{t.name}</p>
                        <p className="font-body text-label-sm text-muted-text tabular-nums">
                          {t.sold} / {t.capacity} sold • {rem} remaining
                        </p>
                      </div>
                      <StatusPill
                        label={rem === 0 ? 'SOLD OUT' : rem <= Math.max(5, Math.floor(t.capacity * 0.15)) ? 'LOW STOCK' : 'ACTIVE'}
                        tone={rem === 0 ? 'error' : rem <= Math.max(5, Math.floor(t.capacity * 0.15)) ? 'warning' : 'success'}
                      />
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-xs items-end">
                      <label className="flex flex-col gap-micro">
                        <span className="font-label text-label-sm text-muted-text">Price (₹)</span>
                        <input
                          type="number"
                          min={0}
                          value={editPriceMap[t.tierId] ?? t.priceInr}
                          onChange={(e) =>
                            setEditPriceMap((prev) => ({
                              ...prev,
                              [t.tierId]: Number(e.target.value),
                            }))
                          }
                          className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface tabular-nums"
                        />
                      </label>
                      <label className="flex flex-col gap-micro">
                        <span className="font-label text-label-sm text-muted-text">Capacity</span>
                        <input
                          type="number"
                          min={Math.max(1, t.sold)}
                          value={editCapMap[t.tierId] ?? t.capacity}
                          onChange={(e) =>
                            setEditCapMap((prev) => ({
                              ...prev,
                              [t.tierId]: Number(e.target.value),
                            }))
                          }
                          className="h-[40px] px-xs rounded-md border border-border-line bg-card-surface tabular-nums"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => saveTier(t.tierId)}
                        className="h-[40px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm"
                      >
                        Save Tier
                      </button>
                      <button
                        type="button"
                        onClick={() => saveTier(t.tierId, Math.round(t.priceInr * 1.1))}
                        className="h-[40px] px-sm rounded-md bg-card-surface border border-border-line text-main-text font-label text-label-sm tabular-nums hover:border-electric-purple"
                      >
                        +10% ({formatInrRaw(Math.round(t.priceInr * 1.1))})
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>

            <section className="lg:col-span-5 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
              <h2 className="font-headline text-title-md text-main-text">Promo Codes Manager</h2>
              <form onSubmit={createPromo} className="grid grid-cols-1 sm:grid-cols-2 gap-xs">
                <input
                  required
                  type="text"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                  placeholder="Code (e.g. FEST200)"
                  className="h-[42px] px-sm rounded-md border border-border-line uppercase sm:col-span-2"
                />
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as 'FLAT' | 'PERCENT')}
                  className="h-[42px] px-sm rounded-md border border-border-line"
                >
                  <option value="FLAT">Flat ₹ off</option>
                  <option value="PERCENT">Percent % off</option>
                </select>
                <input
                  required
                  type="number"
                  min={1}
                  max={newType === 'PERCENT' ? 90 : undefined}
                  value={newValue}
                  onChange={(e) => setNewValue(Number(e.target.value))}
                  placeholder={newType === 'PERCENT' ? '% off' : '₹ off'}
                  className="h-[42px] px-sm rounded-md border border-border-line tabular-nums"
                />
                <input
                  type="number"
                  min={1}
                  value={newLimit}
                  onChange={(e) => setNewLimit(Number(e.target.value))}
                  placeholder="Usage limit"
                  className="h-[42px] px-sm rounded-md border border-border-line tabular-nums"
                />
                <select
                  value={newEventScope}
                  onChange={(e) => setNewEventScope(e.target.value)}
                  className="h-[42px] px-sm rounded-md border border-border-line"
                >
                  <option value="">All my events</option>
                  {events.map((ev) => (
                    <option key={ev._id} value={ev._id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="min-h-[42px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:brightness-110 transition sm:col-span-2"
                >
                  Create Promo Code
                </button>
              </form>

              <div className="flex flex-col gap-xs pt-xs border-t border-border-line">
                {promos.length === 0 ? (
                  <p className="font-body text-label-md text-muted-text">
                    No promo codes yet. Create a flat or percentage discount above.
                  </p>
                ) : (
                  promos.map((p) => (
                    <div
                      key={p.id}
                      className="p-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-label text-label-lg text-electric-purple">{p.code}</span>
                        <p className="font-body text-label-sm text-muted-text tabular-nums">
                          {p.discountType === 'PERCENT'
                            ? `${p.discountValue}% off`
                            : `Flat ₹${p.discountValue} off`}{' '}
                          • Used {p.usedCount}/{p.usageLimit}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => togglePromo(p.id, p.active)}
                        className={`min-h-[32px] px-xs rounded-full font-label text-label-sm shrink-0 ${
                          p.active
                            ? 'bg-success/15 text-success'
                            : 'bg-border-line text-muted-text'
                        }`}
                      >
                        {p.active ? 'Active' : 'Paused'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </OrganizerLayout>
  );
}
