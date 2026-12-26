import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { apiFetch } from '../../lib/api';
import { formatInr, formatInrRaw } from '../../lib/format';
import { EmptyState } from '../../components/ui/StateViews';
import { EventImage } from '../../components/ui/EventImage';
import { ReservationTimerBanner } from '../../components/ui/ReservationTimerBanner';
import { CheckoutStepperBanner } from '../../components/booking/CheckoutStepperBanner';

export function CartPage() {
  const {
    cart,
    setCart,
    clearCart,
    ticketCount,
    subtotalInr,
    feePercent,
    gstPercent,
    convenienceFeeInr,
    gstInr,
    totalInr,
  } = useCart();
  const navigate = useNavigate();
  const [promoInput, setPromoInput] = useState(cart.promoCode || '');
  const [promoError, setPromoError] = useState('');

  if (!cart.event || ticketCount === 0) {
    return (
      <div className="max-w-container-max mx-auto px-sm md:px-md py-2xl">
        <EmptyState
          icon="shopping_cart"
          title="Your Cart is Empty"
          message="Find concerts, comedy shows, workshops or food festivals happening near you."
          ctaLabel="Explore Live Events"
          ctaTo="/explore"
        />
      </div>
    );
  }

  const updateTierQty = (tierId: string, delta: number) => {
    const matched = cart.event?.ticketTiers.find((t) => t.tierId === tierId);
    const maxCap = matched
      ? Math.min(10, Math.max(0, matched.remaining ?? matched.capacity - matched.sold))
      : 10;
    setCart((prev) => ({
      ...prev,
      idempotencyKey:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ord-${Date.now().toString(36)}`,
      pendingBookingCode: null,
      discountInr: 0,
      promoCode: null,
      items: prev.items
        .map((it) =>
          it.tierId === tierId
            ? { ...it, quantity: Math.max(0, Math.min(maxCap, it.quantity + delta)) }
            : it
        )
        .filter((it) => it.quantity > 0),
    }));
  };

  const removeSeat = (seatId: string) => {
    if (cart.event?._id && cart.sessionId && cart.holdToken) {
      apiFetch(`/events/${cart.event._id}/seats/release`, {
        method: 'POST',
        body: JSON.stringify({
          sessionId: cart.sessionId,
          holdToken: cart.holdToken,
          seatIds: [seatId],
        }),
      }).catch(() => {});
    }
    setCart((prev) => ({
      ...prev,
      idempotencyKey:
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ord-${Date.now().toString(36)}`,
      pendingBookingCode: null,
      seats: prev.seats.filter((s) => s.seatId !== seatId),
    }));
  };

  const removeAddOn = (addOnId: string) => {
    setCart((prev) => ({
      ...prev,
      addOns: prev.addOns.filter((a) => a.addOnId !== addOnId),
    }));
  };

  const applyPromo = async () => {
    setPromoError('');
    try {
      const res = await apiFetch<{ code: string; discountInr: number }>('/bookings/validate-promo', {
        method: 'POST',
        body: JSON.stringify({
          code: promoInput,
          subtotalInr,
          eventId: cart.event?._id,
        }),
      });
      setCart((prev) => ({ ...prev, promoCode: res.code, discountInr: res.discountInr }));
    } catch (err) {
      setPromoError(err instanceof Error ? err.message : 'Invalid promo code');
    }
  };

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg eg-page-enter">
      <ReservationTimerBanner
        expiresAt={cart.holdExpiresAt}
        eventSlug={cart.event.slug}
        onExpired={() => clearCart(true)}
      />

      <CheckoutStepperBanner
        currentStep={2}
        eventTitle={cart.event.title}
        title={`Your Cart (${ticketCount} ${ticketCount === 1 ? 'Pass' : 'Passes'})`}
        subtitle="Review your selected passes, apply promo codes, and confirm pricing before checkout."
      />

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => clearCart(true)}
          className="min-h-[44px] px-sm font-label text-label-md text-error hover:underline"
        >
          Clear Cart
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <div className="lg:col-span-8 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
          <div className="flex flex-col sm:flex-row gap-md pb-md border-b border-border-line">
            <div className="w-28 rounded-md overflow-hidden shrink-0">
              <EventImage
                src={cart.event.coverImage}
                alt={cart.event.title}
                category={cart.event.category}
                sizes="112px"
              />
            </div>
            <div>
              <h2 className="font-title text-title-md text-main-text">{cart.event.title}</h2>
              <p className="font-body text-body-md text-muted-text">
                {cart.sessionLabel} • {cart.event.venueName}
              </p>
            </div>
          </div>

          {cart.seats.length > 0 ? (
            <div className="flex flex-col gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Reserved Seats (10-min Hold)
              </span>
              {cart.seats.map((s) => (
                <div
                  key={s.seatId}
                  className="flex items-center justify-between gap-sm py-xs border-b border-border-line/60"
                >
                  <span className="font-body text-body-md">
                    {s.tierName} — Seat <strong>{s.seatId}</strong>
                  </span>
                  <div className="flex items-center gap-sm">
                    <span className="font-price text-price-md tabular-nums">
                      {formatInrRaw(s.priceInr)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeSeat(s.seatId)}
                      aria-label={`Remove seat ${s.seatId}`}
                      className="text-muted-text hover:text-error inline-flex items-center"
                    >
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Selected Passes
              </span>
              {cart.items.map((item) => (
                <div
                  key={item.tierId}
                  className="flex flex-wrap items-center justify-between gap-sm py-xs border-b border-border-line/60"
                >
                  <div>
                    <p className="font-body text-body-md text-main-text">{item.tierName}</p>
                    <p className="font-label text-label-sm text-muted-text tabular-nums">
                      {formatInr(item.priceInr)} each
                    </p>
                  </div>
                  <div className="flex items-center gap-sm">
                    <div className="flex items-center gap-xs bg-page-bg border border-border-line rounded-md px-xs py-micro">
                      <button
                        type="button"
                        aria-label={`Decrease ${item.tierName}`}
                        onClick={() => updateTierQty(item.tierId, -1)}
                        className="w-7 h-7 rounded bg-card-surface border border-border-line font-bold"
                      >
                        −
                      </button>
                      <span className="w-6 text-center font-price tabular-nums">{item.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase ${item.tierName}`}
                        onClick={() => updateTierQty(item.tierId, 1)}
                        className="w-7 h-7 rounded bg-deep-navy text-card-surface font-bold"
                      >
                        +
                      </button>
                    </div>
                    <span className="font-price text-price-md tabular-nums min-w-[70px] text-right">
                      {formatInr(item.priceInr * item.quantity)}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateTierQty(item.tierId, -item.quantity)}
                      aria-label={`Remove ${item.tierName}`}
                      className="text-muted-text hover:text-error inline-flex items-center"
                    >
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {cart.addOns.length > 0 && (
            <div className="flex flex-col gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">Add-ons</span>
              {cart.addOns.map((a) => (
                <div key={a.addOnId} className="flex items-center justify-between py-xs">
                  <span className="font-body text-body-md">
                    {a.name} × {a.quantity}
                  </span>
                  <div className="flex items-center gap-sm">
                    <span className="font-price text-price-md tabular-nums">
                      {formatInrRaw(a.priceInr * a.quantity)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeAddOn(a.addOnId)}
                      aria-label={`Remove ${a.name}`}
                      className="text-muted-text hover:text-error inline-flex items-center"
                    >
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Price Breakup */}
        <aside className="lg:col-span-4 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
          <h2 className="font-headline text-title-md text-main-text">Price Breakup</h2>
          <div className="flex gap-xs">
            <input
              type="text"
              value={promoInput}
              onChange={(e) => setPromoInput(e.target.value)}
              placeholder="Enter promo code"
              className="flex-1 h-[44px] px-sm rounded-md border border-border-line text-body-md uppercase"
            />
            <button
              type="button"
              onClick={applyPromo}
              className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md"
            >
              Apply
            </button>
          </div>
          {promoError && <p className="font-label text-label-sm text-error">{promoError}</p>}

          <div className="flex flex-col gap-xs border-t border-border-line pt-sm text-body-md">
            <div className="flex justify-between">
              <span className="text-muted-text">
                Subtotal ({ticketCount} ticket{ticketCount === 1 ? '' : 's'})
              </span>
              <span className="font-price tabular-nums">{formatInrRaw(subtotalInr)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-text">Convenience Fee ({feePercent}%)</span>
              <span className="font-price tabular-nums">{formatInrRaw(convenienceFeeInr)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-text">GST ({gstPercent}% on fee)</span>
              <span className="font-price tabular-nums">{formatInrRaw(gstInr)}</span>
            </div>
            {cart.discountInr > 0 && (
              <div className="flex justify-between text-success">
                <span>Promo ({cart.promoCode})</span>
                <span className="font-price tabular-nums">−{formatInrRaw(cart.discountInr)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-border-line pt-sm font-headline text-title-md">
              <span>Total Payable</span>
              <span className="tabular-nums">{formatInrRaw(totalInr)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/checkout')}
            className="w-full min-h-[48px] rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95"
          >
            Proceed to Attendee Details
          </button>
          <Link
            to={
              cart.seats.length > 0
                ? `/events/${cart.event.slug}/seats`
                : `/events/${cart.event.slug}/tickets`
            }
            className="text-center font-label text-label-md text-electric-purple hover:underline"
          >
            Add more passes
          </Link>
        </aside>
      </div>
    </div>
  );
}
