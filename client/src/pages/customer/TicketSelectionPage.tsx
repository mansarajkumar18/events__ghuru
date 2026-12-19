import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCart } from '../../context/CartContext';
import type { EventDoc } from '../../types';
import { formatInr } from '../../lib/format';
import { CardSkeleton } from '../../components/ui/StateViews';

export function TicketSelectionPage() {
  const { idOrSlug } = useParams();
  const navigate = useNavigate();
  const { setCart } = useCart();

  const [event, setEvent] = useState<EventDoc | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [addOnQty, setAddOnQty] = useState<Record<string, number>>({});
  const [promoInput, setPromoInput] = useState('');
  const [promoResult, setPromoResult] = useState<{ code: string; discountInr: number; description: string } | null>(null);
  const [promoError, setPromoError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ event: EventDoc }>(`/events/${idOrSlug}`)
      .then((res) => setEvent(res.event))
      .finally(() => setLoading(false));
  }, [idOrSlug]);

  if (loading || !event) {
    return <div className="max-w-container-max mx-auto p-md"><CardSkeleton count={1} /></div>;
  }

  const isEnded = Boolean(event.isEnded || (event.startAt && new Date(event.startAt) <= new Date()));
  const isSoldOut = Boolean(event.isSoldOut || event.availabilityStatus === 'SOLD_OUT');
  if (isEnded || isSoldOut) {
    return (
      <div className="max-w-2xl mx-auto px-sm md:px-md py-2xl text-center bg-card-surface border border-border-line rounded-lg my-xl flex flex-col gap-md items-center">
        <span className="material-symbols-outlined text-[48px] text-muted-text" aria-hidden="true">
          {isEnded ? 'event_busy' : 'confirmation_number'}
        </span>
        <h1 className="font-headline text-headline-md text-main-text">
          {isEnded ? 'This event has ended' : 'This event is sold out'}
        </h1>
        <p className="font-body text-body-md text-muted-text">
          {isEnded
            ? 'Ticket bookings are closed because this event has already started or ended.'
            : 'All passes for this show have been booked.'}
        </p>
        <button
          type="button"
          onClick={() => navigate(`/events/${event.slug}`)}
          className="min-h-[44px] px-lg rounded-md bg-deep-navy text-card-surface font-label text-label-md"
        >
          Back to Event Page
        </button>
      </div>
    );
  }

  const updateTier = (tierId: string, delta: number) => {
    setQuantities((prev) => ({
      ...prev,
      [tierId]: Math.max(0, Math.min(10, (prev[tierId] || 0) + delta)),
    }));
  };

  const subtotal =
    event.ticketTiers.reduce((s, t) => s + t.priceInr * (quantities[t.tierId] || 0), 0) +
    (event.addOns || []).reduce((s, a) => s + a.priceInr * (addOnQty[a.addOnId] || 0), 0);

  const totalCount = Object.values(quantities).reduce((a, b) => a + b, 0);

  const applyPromo = async () => {
    setPromoError('');
    try {
      const res = await apiFetch<{ code: string; discountInr: number; description: string }>(
        '/bookings/validate-promo',
        {
          method: 'POST',
          body: JSON.stringify({ code: promoInput, subtotalInr: subtotal, eventId: event._id }),
        }
      );
      setPromoResult(res);
    } catch (err) {
      setPromoResult(null);
      setPromoError(err instanceof Error ? err.message : 'Invalid promo code');
    }
  };

  const proceedToCart = () => {
    const items = event.ticketTiers
      .filter((t) => (quantities[t.tierId] || 0) > 0)
      .map((t) => ({
        tierId: t.tierId,
        tierName: t.name,
        priceInr: t.priceInr,
        quantity: quantities[t.tierId],
      }));

    const addOns = (event.addOns || [])
      .filter((a) => (addOnQty[a.addOnId] || 0) > 0)
      .map((a) => ({
        addOnId: a.addOnId,
        name: a.name,
        priceInr: a.priceInr,
        quantity: addOnQty[a.addOnId],
      }));

    setCart((prev) => ({
      ...prev,
      event,
      sessionId: event.sessions?.[0]?.sessionId || 'sess-1',
      sessionLabel: event.sessions?.[0]?.label || event.dateDisplay,
      sessionDate: event.dateDisplay,
      seats: [],
      items,
      addOns,
      promoCode: promoResult?.code || null,
      discountInr: promoResult?.discountInr || 0,
    }));
    navigate('/cart');
  };

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div>
        <span className="font-label text-label-sm uppercase text-electric-purple">{event.title}</span>
        <h1 className="font-headline text-headline-lg text-main-text">Choose Your Tickets</h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <div className="lg:col-span-8 flex flex-col gap-md">
          {event.ticketTiers.map((tier) => {
            const qty = quantities[tier.tierId] || 0;
            return (
              <div
                key={tier.tierId}
                className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col sm:flex-row sm:items-center justify-between gap-md shadow-sm"
              >
                <div className="flex flex-col gap-micro">
                  <div className="flex items-center gap-xs">
                    <h2 className="font-title text-title-md text-main-text">{tier.name}</h2>
                    {tier.status === 'FAST_FILLING' && (
                      <span className="px-xs py-micro rounded-full bg-warning/15 text-main-text font-label text-label-sm uppercase">
                        Fast Filling
                      </span>
                    )}
                  </div>
                  <p className="font-body text-body-md text-muted-text">{tier.description}</p>
                  {tier.perks?.length > 0 && (
                    <div className="flex flex-wrap gap-xs pt-micro">
                      {tier.perks.map((p) => (
                        <span key={p} className="px-xs py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm">
                          {p}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-md shrink-0">
                  <div className="text-right">
                    <p className="font-price text-price-lg text-main-text tabular-nums">
                      {formatInr(tier.priceInr)}
                    </p>
                    {tier.originalPriceInr && (
                      <p className="font-label text-label-sm text-muted-text line-through tabular-nums">
                        {formatInr(tier.originalPriceInr)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-xs bg-page-bg border border-border-line rounded-md p-micro">
                    <button
                      type="button"
                      onClick={() => updateTier(tier.tierId, -1)}
                      className="w-10 h-10 rounded-sm bg-card-surface border border-border-line font-headline text-title-md"
                    >
                      −
                    </button>
                    <span className="w-8 text-center font-price text-price-md tabular-nums">{qty}</span>
                    <button
                      type="button"
                      onClick={() => updateTier(tier.tierId, 1)}
                      className="w-10 h-10 rounded-sm bg-deep-navy text-card-surface font-headline text-title-md"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {event.addOns?.length > 0 && (
            <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
              <h2 className="font-headline text-title-md text-main-text">Optional Add-ons</h2>
              {event.addOns.map((addon) => {
                const qty = addOnQty[addon.addOnId] || 0;
                return (
                  <div key={addon.addOnId} className="flex items-center justify-between gap-sm py-xs border-b last:border-b-0 border-border-line">
                    <div>
                      <p className="font-label text-label-lg text-main-text">{addon.name}</p>
                      <p className="font-body text-label-md text-muted-text">{addon.description}</p>
                    </div>
                    <div className="flex items-center gap-sm">
                      <span className="font-price text-price-md tabular-nums">{formatInr(addon.priceInr)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAddOnQty((prev) => ({
                            ...prev,
                            [addon.addOnId]: qty > 0 ? 0 : 1,
                          }))
                        }
                        className={`min-h-[40px] px-sm rounded-md font-label text-label-md ${
                          qty > 0
                            ? 'bg-electric-purple text-card-surface'
                            : 'bg-page-bg border border-border-line text-main-text'
                        }`}
                      >
                        {qty > 0 ? 'Added ✓' : 'Add'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </div>

        {/* Promo & Summary Sidebar */}
        <aside className="lg:col-span-4 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md sticky top-24">
          <h2 className="font-headline text-title-md text-main-text">Promo Code &amp; Bank Offers</h2>
          <div className="flex gap-xs">
            <input
              type="text"
              value={promoInput}
              onChange={(e) => setPromoInput(e.target.value)}
              placeholder="Enter promo code"
              className="flex-1 h-[48px] px-sm rounded-md border border-border-line text-body-md uppercase"
            />
            <button
              type="button"
              onClick={applyPromo}
              disabled={subtotal === 0}
              className="min-h-[48px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md disabled:opacity-50"
            >
              Apply
            </button>
          </div>
          {promoResult && (
            <p className="font-label text-label-md text-success">
              Applied {promoResult.code}: −{formatInr(promoResult.discountInr)} ({promoResult.description})
            </p>
          )}
          {promoError && <p className="font-label text-label-md text-error">{promoError}</p>}

          <div className="border-t border-border-line pt-sm flex flex-col gap-xs">
            <div className="flex justify-between font-body text-body-md">
              <span>Tickets ({totalCount})</span>
              <span className="tabular-nums font-price">{formatInr(subtotal)}</span>
            </div>
            {promoResult && (
              <div className="flex justify-between font-body text-body-md text-success">
                <span>Promo Discount</span>
                <span className="tabular-nums">−{formatInr(promoResult.discountInr)}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={totalCount === 0}
            onClick={proceedToCart}
            className="w-full min-h-[48px] rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg disabled:opacity-50"
          >
            Continue to Cart
          </button>
        </aside>
      </div>
    </div>
  );
}
