import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';

const METHODS = [
  { id: 'UPI', label: 'UPI (GPay, PhonePe, Paytm, BHIM)', provider: 'Google Pay UPI', icon: 'qr_code' },
  { id: 'CARD', label: 'Credit / Debit Card (Visa, Mastercard, RuPay)', provider: 'HDFC Visa Card', icon: 'credit_card' },
  { id: 'NETBANKING', label: 'NetBanking (HDFC, ICICI, SBI, Axis)', provider: 'HDFC NetBanking', icon: 'account_balance' },
  { id: 'WALLET', label: 'Wallets & Pay Later', provider: 'Amazon Pay Wallet', icon: 'account_balance_wallet' },
] as const;

export function PaymentPage() {
  const { cart, clearCart, ticketCount, totalInr } = useCart();
  const navigate = useNavigate();

  const [method, setMethod] = useState<'UPI' | 'CARD' | 'NETBANKING' | 'WALLET'>('UPI');
  const [upiId, setUpiId] = useState('aarav@okhdfcbank');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!cart.event || ticketCount === 0) {
      navigate('/cart');
    }
  }, [cart.event, ticketCount]);

  const handlePay = async () => {
    if (!cart.event) return;
    setSubmitting(true);
    setError('');
    try {
      const provider = METHODS.find((m) => m.id === method)?.provider || 'Razorpay UPI';
      const res = await apiFetch<{ booking: { bookingCode: string } }>('/bookings', {
        method: 'POST',
        body: JSON.stringify({
          eventMongoId: cart.event._id,
          sessionId: cart.sessionId,
          sessionLabel: cart.sessionLabel,
          sessionDate: cart.sessionDate,
          seats: cart.seats,
          items: cart.items,
          addOns: cart.addOns,
          promoCode: cart.promoCode,
          attendeeName: cart.attendeeName || 'Guest Attendee',
          attendeeEmail: cart.attendeeEmail || 'guest@eventghuru.in',
          attendeePhone: cart.attendeePhone || '+91 98400 00000',
          attendees: cart.attendees,
          paymentMethod: method,
          paymentProvider: provider,
          splitPay: cart.splitPayEnabled
            ? { enabled: true, friendsCount: cart.splitFriendsCount, shareInr: Math.round(totalInr / cart.splitFriendsCount) }
            : null,
        }),
      });
      clearCart();
      navigate(`/booking-confirmed/${res.booking.bookingCode}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment failed. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!cart.event) return null;

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div>
        <span className="font-label text-label-sm uppercase text-electric-purple">
          Step 3 of 3 • 256-bit TLS Encrypted
        </span>
        <h1 className="font-headline text-headline-lg text-main-text">Choose Payment Method</h1>
      </div>

      {error && (
        <div className="p-md rounded-md bg-error/15 text-error font-label text-label-md">{error}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <div className="lg:col-span-8 flex flex-col gap-md">
          {METHODS.map((m) => (
            <div
              key={m.id}
              onClick={() => setMethod(m.id)}
              className={`bg-card-surface border rounded-lg p-md cursor-pointer transition ${
                method === m.id
                  ? 'border-electric-purple ring-2 ring-electric-purple/20'
                  : 'border-border-line hover:border-electric-purple/40'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-sm">
                  <span className="w-10 h-10 rounded-md bg-purple-light text-electric-purple inline-flex items-center justify-center">
                    <span className="material-symbols-outlined">{m.icon}</span>
                  </span>
                  <div>
                    <p className="font-title text-label-lg text-main-text">{m.label}</p>
                    <p className="font-body text-label-md text-muted-text">Instant confirmation</p>
                  </div>
                </div>
                <input
                  type="radio"
                  checked={method === m.id}
                  onChange={() => setMethod(m.id)}
                  className="text-electric-purple"
                />
              </div>
              {method === 'UPI' && m.id === 'UPI' && (
                <div className="mt-md pt-sm border-t border-border-line flex flex-col sm:flex-row gap-xs">
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="Enter UPI ID (e.g. name@okicici)"
                    className="flex-1 h-[48px] px-sm rounded-md border border-border-line"
                  />
                  <span className="inline-flex items-center px-sm text-label-sm text-success font-label">
                    Verified VPA
                  </span>
                </div>
              )}
            </div>
          ))}

          {cart.splitPayEnabled && (
            <section className="bg-purple-light/70 border border-electric-purple/20 rounded-lg p-md flex flex-col gap-xs">
              <h2 className="font-headline text-title-md text-main-text">
                Split with Friends Status
              </h2>
              <p className="font-body text-body-md text-main-text tabular-nums">
                Splitting across {cart.splitFriendsCount} friends:{' '}
                <strong>{formatInrRaw(Math.round(totalInr / cart.splitFriendsCount))}</strong> per
                person. Payment links will be generated upon confirmation.
              </p>
            </section>
          )}
        </div>

        <aside className="lg:col-span-4 bg-deep-navy text-card-surface rounded-lg p-lg flex flex-col gap-md">
          <h2 className="font-headline text-title-md">Payment Summary</h2>
          <p className="font-body text-body-md text-purple-light">{cart.event.title}</p>
          <div className="flex justify-between border-t border-navy-surface pt-sm">
            <span className="font-body text-purple-light">Payable Now</span>
            <span className="font-headline text-headline-md tabular-nums">
              {formatInrRaw(totalInr)}
            </span>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={handlePay}
            className="w-full min-h-[48px] rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95 disabled:opacity-60"
          >
            {submitting ? 'Confirming Atomic Booking...' : `Pay ${formatInrRaw(totalInr)}`}
          </button>
          <p className="font-label text-label-sm text-purple-light text-center">
            Instant QR ticket issued immediately in PostgreSQL &amp; MongoDB
          </p>
        </aside>
      </div>
    </div>
  );
}
