import { useEffect, useState } from 'react';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { EventDoc } from '../../types';

interface PromoItem {
  id: string;
  code: string;
  discountType: string;
  discountValue: number;
  usedCount: number;
  usageLimit: number;
  active: boolean;
}

export function TicketPricingPage() {
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [promos, setPromos] = useState<PromoItem[]>([]);
  const [newCode, setNewCode] = useState('');
  const [newValue, setNewValue] = useState(150);
  const [msg, setMsg] = useState('');

  const load = async () => {
    try {
      const [dash, pr] = await Promise.all([
        apiFetch<{ events: EventDoc[] }>('/organizer/dashboard'),
        apiFetch<{ promos: PromoItem[] }>('/organizer/promos'),
      ]);
      setEvents(dash.events);
      if (!selectedEventId && dash.events[0]) setSelectedEventId(dash.events[0]._id);
      setPromos(pr.promos);
    } catch {
      // handled gracefully
    }
  };

  useEffect(() => {
    load();
  }, []);

  const selectedEvent = events.find((e) => e._id === selectedEventId);

  const bumpTierPrice = async (tierId: string, pct: number) => {
    if (!selectedEvent) return;
    const updatedTiers = selectedEvent.ticketTiers.map((t) =>
      t.tierId === tierId ? { ...t, priceInr: Math.round(t.priceInr * (1 + pct / 100)) } : t
    );
    await apiFetch(`/organizer/events/${selectedEvent._id}/pricing`, {
      method: 'PATCH',
      body: JSON.stringify({ ticketTiers: updatedTiers }),
    });
    setMsg('Ticket tier pricing updated!');
    load();
  };

  const createPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/organizer/promos', {
      method: 'POST',
      body: JSON.stringify({
        code: newCode,
        discountType: 'FLAT',
        discountValue: Number(newValue),
      }),
    });
    setNewCode('');
    setMsg('Promo code saved!');
    load();
  };

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Tickets &amp; Pricing — {selectedEvent?.title || 'Select Event'}
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Manage tier inventory, dynamic pricing &amp; promo codes.
          </p>
        </div>
        <select
          value={selectedEventId}
          onChange={(e) => setSelectedEventId(e.target.value)}
          className="h-[44px] px-sm rounded-md border border-border-line bg-card-surface font-label text-label-md"
        >
          {events.map((ev) => (
            <option key={ev._id} value={ev._id}>{ev.title}</option>
          ))}
        </select>
      </div>

      {msg && <p className="p-sm rounded-md bg-success/15 text-main-text font-label text-label-md">{msg}</p>}

      {selectedEvent && (
        <section className="bg-purple-light/60 border border-electric-purple/20 rounded-lg p-md flex items-center justify-between gap-sm">
          <div className="flex items-center gap-sm">
            <span className="material-symbols-outlined text-electric-purple">trending_up</span>
            <p className="font-label text-label-lg text-main-text">
              Demand is high — consider +10% on high-velocity tiers
            </p>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg">
        <section className="lg:col-span-7 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
          <h2 className="font-headline text-title-md text-main-text">Ticket Tiers</h2>
          {(selectedEvent?.ticketTiers || []).map((t) => (
            <div key={t.tierId} className="p-md rounded-md bg-page-bg border border-border-line flex flex-wrap items-center justify-between gap-sm">
              <div>
                <p className="font-title text-label-lg text-main-text">{t.name}</p>
                <p className="font-body text-label-md text-muted-text tabular-nums">
                  {t.sold} / {t.capacity} sold
                </p>
              </div>
              <div className="flex items-center gap-sm">
                <span className="font-price text-title-md tabular-nums">{formatInrRaw(t.priceInr)}</span>
                <button
                  type="button"
                  onClick={() => bumpTierPrice(t.tierId, 10)}
                  className="min-h-[36px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm"
                >
                  +10%
                </button>
              </div>
            </div>
          ))}
        </section>

        <section className="lg:col-span-5 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
          <h2 className="font-headline text-title-md text-main-text">Promo Codes Manager</h2>
          <form onSubmit={createPromo} className="flex gap-xs">
            <input
              required
              type="text"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="FEST200"
              className="flex-1 h-[44px] px-sm rounded-md border border-border-line uppercase"
            />
            <input
              type="number"
              value={newValue}
              onChange={(e) => setNewValue(Number(e.target.value))}
              className="w-24 h-[44px] px-sm rounded-md border border-border-line tabular-nums"
            />
            <button type="submit" className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:brightness-110 transition">
              Add
            </button>
          </form>

          <div className="flex flex-col gap-xs">
            {promos.map((p) => (
              <div key={p.id} className="p-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between">
                <div>
                  <span className="font-label text-label-lg text-electric-purple">{p.code}</span>
                  <p className="font-body text-label-sm text-muted-text tabular-nums">
                    {p.discountType === 'PERCENT' ? `${p.discountValue}% off` : `Flat ₹${p.discountValue} off`} • Used {p.usedCount}/{p.usageLimit}
                  </p>
                </div>
                <span className="px-xs py-micro rounded-full bg-success/15 font-label text-label-sm">Active</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </OrganizerLayout>
  );
}
