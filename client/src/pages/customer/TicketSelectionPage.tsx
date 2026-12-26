import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCart } from '../../context/CartContext';
import type { EventDoc } from '../../types';
import { formatInr, formatInrRaw } from '../../lib/format';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';
import { CheckoutStepperBanner } from '../../components/booking/CheckoutStepperBanner';

export function TicketSelectionPage() {
  const { idOrSlug } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setCart, ensureHoldToken } = useCart();

  const [event, setEvent] = useState<EventDoc | null>(null);
  const [sessionId, setSessionId] = useState(searchParams.get('sessionId') || '');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [addOnQty, setAddOnQty] = useState<Record<string, number>>({});
  const [promoInput, setPromoInput] = useState('');
  const [promoResult, setPromoResult] = useState<{
    code: string;
    discountInr: number;
    description: string;
  } | null>(null);
  const [promoError, setPromoError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ event: EventDoc }>(`/events/${idOrSlug}`);
      setEvent(res.event);
      setSessionId((prev) => prev || res.event.sessions?.[0]?.sessionId || 'sess-1');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load event passes');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [idOrSlug]);

  if (loading) {
    return (
      <div className="max-w-container-max mx-auto p-md">
        <CardSkeleton count={1} />
      </div>
    );
  }
  if (error || !event) {
    return (
      <div className="max-w-container-max mx-auto p-md">
        <ErrorRetry message={error || 'Event not found'} onRetry={load} />
      </div>
    );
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

  const updateTier = (tierId: string, delta: number, maxLeft: number) => {
    const cap = Math.min(10, Math.max(0, maxLeft));
    setQuantities((prev) => ({
      ...prev,
      [tierId]: Math.max(0, Math.min(cap, (prev[tierId] || 0) + delta)),
    }));
  };

  const subtotal =
    event.ticketTiers.reduce((s, t) => s + t.priceInr * (quantities[t.tierId] || 0), 0) +
    (event.addOns || []).reduce((s, a) => s + a.priceInr * (addOnQty[a.addOnId] || 0), 0);

  const feePercent = event.convenienceFeePercent ?? 6.5;
  const gstPercent = event.gstPercent ?? 18.0;
  const convenienceFee = subtotal > 0 ? Math.round((subtotal * feePercent) / 100) : 0;
  const gst = convenienceFee > 0 ? Math.round((convenienceFee * gstPercent) / 100) : 0;
  const discount = promoResult?.discountInr ?? 0;
  const allInTotal = Math.max(0, subtotal + convenienceFee + gst - discount);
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
    const activeSession =
      event.sessions.find((s) => s.sessionId === sessionId) || event.sessions[0];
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

    const holdToken = ensureHoldToken();
    const newKey =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;

    setCart((prev) => ({
      ...prev,
      event,
      sessionId: activeSession?.sessionId || 'sess-1',
      sessionLabel: activeSession?.label || event.dateDisplay,
      sessionDate: event.dateDisplay,
      holdToken,
      holdExpiresAt: Date.now() + 10 * 60 * 1000,
      idempotencyKey: newKey,
      pendingBookingCode: null,
      seats: [],
      items,
      addOns,
      promoCode: promoResult?.code || null,
      discountInr: promoResult?.discountInr || 0,
    }));
    navigate('/cart');
  };

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg eg-page-enter">
      <CheckoutStepperBanner
        currentStep={1}
        eventTitle={event.title}
        title="Select Tickets"
        subtitle="Choose your tier and quantity — upfront all-in pricing includes fees & GST."
      />

      {event.sessions.length > 1 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-sm">
          {event.sessions.map((sess) => (
            <button
              key={sess.sessionId}
              type="button"
              onClick={() => setSessionId(sess.sessionId)}
              className={`text-left p-md rounded-lg border transition ${
                sessionId === sess.sessionId
                  ? 'bg-deep-navy text-card-surface border-deep-navy'
                  : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple'
              }`}
            >
              <p className="font-label text-label-sm uppercase text-electric-purple">
                {sess.dateLabel}
              </p>
              <p className="font-title text-label-lg mt-micro">{sess.timeLabel}</p>
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <div className="lg:col-span-8 flex flex-col gap-md">
          {event.ticketTiers.map((tier) => {
            const qty = quantities[tier.tierId] || 0;
            const left = tier.remaining ?? Math.max(0, tier.capacity - tier.sold);
            const tierFee =
              tier.convenienceFeeInr ??
              (tier.priceInr > 0 ? Math.round((tier.priceInr * feePercent) / 100) : 0);
            const tierGst =
              tier.gstInr ?? (tierFee > 0 ? Math.round((tierFee * gstPercent) / 100) : 0);
            const tierAllIn = tier.allInPriceInr ?? tier.priceInr + tierFee + tierGst;
            const soldOutTier = left <= 0;

            return (
              <div
                key={tier.tierId}
                className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col sm:flex-row sm:items-center justify-between gap-md shadow-sm"
              >
                <div className="flex flex-col gap-micro">
                  <div className="flex flex-wrap items-center gap-xs">
                    <h2 className="font-title text-title-md text-main-text">{tier.name}</h2>
                    {soldOutTier ? (
                      <span className="px-xs py-micro rounded-full bg-error/15 text-error font-label text-label-sm uppercase">
                        Sold Out
                      </span>
                    ) : tier.status === 'FAST_FILLING' ? (
                      <span className="px-xs py-micro rounded-full bg-warning/15 text-main-text font-label text-label-sm uppercase">
                        Fast Filling
                      </span>
                    ) : null}
                  </div>
                  <p className="font-body text-body-md text-muted-text">{tier.description}</p>
                  <p className="font-label text-label-sm text-muted-text tabular-nums">
                    {soldOutTier ? '0 passes remaining' : `${left} remaining`}
                    {tier.priceInr > 0
                      ? ` • ${formatInr(tier.priceInr)} + ${formatInr(tierFee)} fee + ${formatInr(tierGst)} GST`
                      : ''}
                  </p>
                  {tier.perks?.length > 0 && (
                    <div className="flex flex-wrap gap-xs pt-micro">
                      {tier.perks.map((p) => (
                        <span
                          key={p}
                          className="px-xs py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm"
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-md shrink-0">
                  <div className="text-right">
                    <p className="font-price text-price-lg text-main-text tabular-nums">
                      {tierAllIn === 0 ? 'Free' : formatInr(tierAllIn)}
                    </p>
                    {tierAllIn > 0 && (
                      <p className="font-label text-label-sm text-muted-text">all-in per pass</p>
                    )}
                  </div>
                  <div className="flex items-center gap-xs bg-page-bg border border-border-line rounded-md p-micro">
                    <button
                      type="button"
                      aria-label={`Decrease quantity for ${tier.name}`}
                      disabled={qty === 0}
                      onClick={() => updateTier(tier.tierId, -1, left)}
                      className="w-10 h-10 rounded-sm bg-card-surface border border-border-line font-headline text-title-md disabled:opacity-40"
                    >
                      −
                    </button>
                    <span className="w-8 text-center font-price text-price-md tabular-nums">
                      {qty}
                    </span>
                    <button
                      type="button"
                      aria-label={`Increase quantity for ${tier.name}`}
                      disabled={soldOutTier || qty >= Math.min(10, left)}
                      onClick={() => updateTier(tier.tierId, 1, left)}
                      className="w-10 h-10 rounded-sm bg-deep-navy text-card-surface font-headline text-title-md disabled:opacity-40"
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
                  <div
                    key={addon.addOnId}
                    className="flex items-center justify-between gap-sm py-xs border-b last:border-b-0 border-border-line"
                  >
                    <div>
                      <p className="font-label text-label-lg text-main-text">{addon.name}</p>
                      <p className="font-body text-label-md text-muted-text">{addon.description}</p>
                    </div>
                    <div className="flex items-center gap-sm">
                      <span className="font-price text-price-md tabular-nums">
                        {formatInr(addon.priceInr)}
                      </span>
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

        {/* Promo & Upfront All-In Summary Sidebar */}
        <aside className="lg:col-span-4 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md sticky top-24">
          <h2 className="font-headline text-title-md text-main-text">Have a Promo Code?</h2>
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
              Applied {promoResult.code}: −{formatInr(promoResult.discountInr)} (
              {promoResult.description})
            </p>
          )}
          {promoError && <p className="font-label text-label-md text-error">{promoError}</p>}

          <div className="border-t border-border-line pt-sm flex flex-col gap-xs text-body-md">
            <div className="flex justify-between">
              <span className="text-muted-text">Base ({totalCount} pass{totalCount === 1 ? '' : 'es'})</span>
              <span className="tabular-nums font-price">{formatInrRaw(subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-text">Convenience Fee ({feePercent}%)</span>
              <span className="tabular-nums font-price">{formatInrRaw(convenienceFee)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-text">GST ({gstPercent}% on fee)</span>
              <span className="tabular-nums font-price">{formatInrRaw(gst)}</span>
            </div>
            {promoResult && (
              <div className="flex justify-between text-success">
                <span>Promo ({promoResult.code})</span>
                <span className="tabular-nums">−{formatInrRaw(promoResult.discountInr)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-border-line pt-sm font-headline text-title-md">
              <span>All-In Total</span>
              <span className="tabular-nums">{formatInrRaw(allInTotal)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={totalCount === 0}
            onClick={proceedToCart}
            className="w-full min-h-[48px] rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg disabled:opacity-50 hover:brightness-95 transition"
          >
            Continue to Cart • {formatInrRaw(allInTotal)}
          </button>
        </aside>
      </div>
    </div>
  );
}
