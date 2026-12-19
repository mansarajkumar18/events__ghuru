import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { apiFetch } from '../../lib/api';
import { formatInr, formatInrRaw } from '../../lib/format';
import { EmptyState } from '../../components/ui/StateViews';
import { EventImage } from '../../components/ui/EventImage';

export function CartPage() {
  const { cart, setCart, clearCart, ticketCount, subtotalInr, convenienceFeeInr, gstInr, totalInr } =
    useCart();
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
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div className="flex items-center justify-between">
        <h1 className="font-headline text-headline-lg text-main-text">Your Cart (1 Event)</h1>
        <button
          type="button"
          onClick={clearCart}
          className="font-label text-label-md text-error hover:underline"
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
                Reserved Seats
              </span>
              {cart.seats.map((s) => (
                <div key={s.seatId} className="flex justify-between py-xs border-b border-border-line/60">
                  <span className="font-body text-body-md">
                    {s.tierName} — Seat <strong>{s.seatId}</strong>
                  </span>
                  <span className="font-price text-price-md tabular-nums">
                    {formatInrRaw(s.priceInr)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Selected Passes
              </span>
              {cart.items.map((item) => (
                <div key={item.tierId} className="flex justify-between py-xs border-b border-border-line/60">
                  <span className="font-body text-body-md">
                    {item.tierName} × {item.quantity}
                  </span>
                  <span className="font-price text-price-md tabular-nums">
                    {formatInr(item.priceInr * item.quantity)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {cart.addOns.length > 0 && (
            <div className="flex flex-col gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">Add-ons</span>
              {cart.addOns.map((a) => (
                <div key={a.addOnId} className="flex justify-between py-xs">
                  <span className="font-body text-body-md">{a.name} × {a.quantity}</span>
                  <span className="font-price text-price-md tabular-nums">
                    {formatInrRaw(a.priceInr * a.quantity)}
                  </span>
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
              <span className="text-muted-text">Subtotal ({ticketCount} tickets)</span>
              <span className="font-price tabular-nums">{formatInrRaw(subtotalInr)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-text">Convenience Fee (6.5%)</span>
              <span className="font-price tabular-nums">{formatInrRaw(convenienceFeeInr)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-text">GST (18% on fee)</span>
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
          <Link to={`/events/${cart.event.slug}`} className="text-center font-label text-label-md text-electric-purple hover:underline">
            Modify selection
          </Link>
        </aside>
      </div>
    </div>
  );
}
