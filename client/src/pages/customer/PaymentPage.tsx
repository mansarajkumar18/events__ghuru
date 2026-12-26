import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import { ReservationTimerBanner } from '../../components/ui/ReservationTimerBanner';
import { CheckoutStepperBanner } from '../../components/booking/CheckoutStepperBanner';

const METHODS = [
  { id: 'UPI', label: 'UPI (GPay, PhonePe, Paytm, BHIM)', provider: 'Razorpay UPI', icon: 'qr_code' },
  { id: 'CARD', label: 'Credit / Debit Card (Visa, Mastercard, RuPay)', provider: 'Razorpay Card', icon: 'credit_card' },
  { id: 'NETBANKING', label: 'NetBanking (HDFC, ICICI, SBI, Axis)', provider: 'Razorpay NetBanking', icon: 'account_balance' },
  { id: 'WALLET', label: 'Wallets & Pay Later', provider: 'Razorpay Wallet', icon: 'account_balance_wallet' },
] as const;

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

interface PendingGatewayState {
  bookingCode: string;
  orderId: string;
  amountPaise: number;
  configured: boolean;
}

export function PaymentPage() {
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

  const [method, setMethod] = useState<'UPI' | 'CARD' | 'NETBANKING' | 'WALLET'>('UPI');
  const [upiId, setUpiId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [pendingOrder, setPendingOrder] = useState<PendingGatewayState | null>(null);
  const completedRef = useRef(false);

  useEffect(() => {
    if (completedRef.current) return;
    if (!cart.event || ticketCount === 0) {
      navigate('/cart');
      return;
    }
    if (!cart.attendeeName || !cart.attendeeEmail || !cart.attendeePhone) {
      navigate('/checkout');
    }
  }, [cart.event, ticketCount, cart.attendeeName, cart.attendeeEmail, cart.attendeePhone]);

  const ensureIdempotencyKey = () => {
    if (cart.idempotencyKey) return cart.idempotencyKey;
    const key =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    setCart((prev) => ({ ...prev, idempotencyKey: key }));
    return key;
  };

  const handlePay = async () => {
    if (!cart.event || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const provider = METHODS.find((m) => m.id === method)?.provider || 'Razorpay UPI';
      const idempotencyKey = ensureIdempotencyKey();
      const initRes = await apiFetch<{
        alreadyConfirmed?: boolean;
        booking: { bookingCode: string };
        razorpay: { configured: boolean; keyId?: string | null; orderId: string; amountPaise: number; error?: string };
      }>('/bookings/initiate', {
        method: 'POST',
        body: JSON.stringify({
          eventMongoId: cart.event._id,
          sessionId: cart.sessionId,
          sessionLabel: cart.sessionLabel,
          sessionDate: cart.sessionDate,
          holdToken: cart.holdToken,
          idempotencyKey,
          seats: cart.seats,
          items: cart.items,
          addOns: cart.addOns,
          promoCode: cart.promoCode,
          attendeeName: cart.attendeeName,
          attendeeEmail: cart.attendeeEmail,
          attendeePhone: cart.attendeePhone,
          attendees: cart.attendees,
          paymentMethod: method,
          paymentProvider: provider,
        }),
      });

      if (initRes.alreadyConfirmed) {
        completedRef.current = true;
        navigate(`/booking-confirmed/${initRes.booking.bookingCode}`, { replace: true });
        clearCart(false);
        return;
      }

      const bCode = initRes.booking.bookingCode;
      setCart((prev) => ({ ...prev, pendingBookingCode: bCode }));

      if (initRes.razorpay.configured && initRes.razorpay.keyId && initRes.razorpay.orderId) {
        const loaded = await loadRazorpayScript();
        if (!loaded || !window.Razorpay) {
          throw new Error('Could not load Razorpay Checkout SDK. Please retry.');
        }
        const rzp = new window.Razorpay({
          key: initRes.razorpay.keyId,
          amount: initRes.razorpay.amountPaise,
          currency: 'INR',
          name: 'Event Ghuru',
          description: cart.event.title,
          order_id: initRes.razorpay.orderId,
          prefill: {
            name: cart.attendeeName,
            email: cart.attendeeEmail,
            contact: cart.attendeePhone,
          },
          handler: async (resp: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            try {
              await apiFetch('/bookings/verify-payment', {
                method: 'POST',
                body: JSON.stringify({
                  bookingCode: bCode,
                  razorpayOrderId: resp.razorpay_order_id,
                  razorpayPaymentId: resp.razorpay_payment_id,
                  razorpaySignature: resp.razorpay_signature,
                }),
              });
              completedRef.current = true;
              navigate(`/booking-confirmed/${bCode}`, { replace: true });
              clearCart(false);
            } catch (verifyErr) {
              setError(
                verifyErr instanceof Error
                  ? verifyErr.message
                  : 'Payment signature verification failed — retry or check My Bookings.'
              );
              setSubmitting(false);
            }
          },
          modal: {
            ondismiss: () => {
              setError('Payment window dismissed. Your booking selection remains saved to retry.');
              setSubmitting(false);
            },
          },
        });
        rzp.open();
        return;
      }

      // Sandbox test flow when Razorpay API keys are not configured in this environment
      setPendingOrder({
        bookingCode: bCode,
        orderId: initRes.razorpay.orderId,
        amountPaise: initRes.razorpay.amountPaise,
        configured: false,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not initiate payment. Your selection is still saved.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSandboxConfirm = async () => {
    if (!pendingOrder || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const provider = METHODS.find((m) => m.id === method)?.provider || 'Razorpay Test Sandbox';
      await apiFetch('/bookings/confirm-test', {
        method: 'POST',
        body: JSON.stringify({
          bookingCode: pendingOrder.bookingCode,
          paymentMethod: method,
          paymentProvider: provider,
        }),
      });
      const bCode = pendingOrder.bookingCode;
      completedRef.current = true;
      navigate(`/booking-confirmed/${bCode}`, { replace: true });
      clearCart(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test confirmation failed — please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSandboxFail = async () => {
    if (!pendingOrder || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/bookings/fail-test', {
        method: 'POST',
        body: JSON.stringify({ bookingCode: pendingOrder.bookingCode }),
      });
      setError(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!cart.event) return null;

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg eg-page-enter">
      <ReservationTimerBanner
        expiresAt={cart.holdExpiresAt}
        eventSlug={cart.event.slug}
        onExpired={() => clearCart(true)}
      />

      <CheckoutStepperBanner
        currentStep={4}
        eventTitle={cart.event.title}
        title="Choose Payment Method"
        subtitle="Complete your booking via Razorpay — UPI, Cards, NetBanking, or Wallets."
      />

      {error && (
        <div
          role="alert"
          className="p-md rounded-md bg-error/15 border border-error/30 text-error font-label text-label-md flex flex-wrap items-center justify-between gap-sm"
        >
          <span>{error}</span>
          <Link to="/cart" className="underline text-main-text shrink-0">
            Back to Cart
          </Link>
        </div>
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
                    <span className="material-symbols-outlined" aria-hidden="true">
                      {m.icon}
                    </span>
                  </span>
                  <div>
                    <p className="font-title text-label-lg text-main-text">{m.label}</p>
                    <p className="font-body text-label-md text-muted-text">Instant confirmation</p>
                  </div>
                </div>
                <input
                  type="radio"
                  aria-label={m.label}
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
                    placeholder="Enter UPI ID (optional)"
                    className="flex-1 h-[48px] px-sm rounded-md border border-border-line"
                  />
                  <span className="inline-flex items-center px-sm text-label-sm text-muted-text font-label">
                    Razorpay UPI Collect
                  </span>
                </div>
              )}
            </div>
          ))}

          {/* Explicit Sandbox Test Authorization Panel when Gateway Keys are Absent */}
          {pendingOrder && !pendingOrder.configured && (
            <section
              aria-label="Test Mode Payment Authorization"
              className="bg-purple-light/60 border border-electric-purple rounded-lg p-lg flex flex-col gap-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-xs">
                <h2 className="font-headline text-title-md text-main-text">
                  Razorpay Test Sandbox Authorization
                </h2>
                <span className="px-xs py-micro rounded bg-deep-navy text-card-surface font-label text-label-sm tabular-nums">
                  Order {pendingOrder.bookingCode}
                </span>
              </div>
              <p className="font-body text-body-md text-main-text">
                Razorpay API keys are not configured in this environment, so order{' '}
                <strong className="tabular-nums">{pendingOrder.bookingCode}</strong> is held in{' '}
                <strong>PENDING</strong> state ({formatInrRaw(totalInr)}). Authorize below to issue
                QR tickets, or simulate a decline to test safe retry without losing your seats.
              </p>
              <div className="flex flex-wrap gap-sm pt-xs">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSandboxConfirm}
                  className="min-h-[44px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95 disabled:opacity-60"
                >
                  {submitting ? 'Confirming...' : `Confirm Test Payment (${formatInrRaw(totalInr)})`}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSandboxFail}
                  className="min-h-[44px] px-md rounded-md bg-card-surface border border-error/40 text-error font-label text-label-md"
                >
                  Simulate Decline (Test Retry)
                </button>
              </div>
            </section>
          )}
        </div>

        <aside className="lg:col-span-4 bg-deep-navy text-card-surface rounded-lg p-lg flex flex-col gap-md">
          <h2 className="font-headline text-title-md">Payment Summary</h2>
          <div>
            <p className="font-body text-body-md text-card-surface">{cart.event.title}</p>
            <p className="font-label text-label-sm text-purple-light">
              {cart.sessionLabel} • {cart.attendeeName}
            </p>
          </div>
          <div className="border-t border-navy-surface pt-sm flex flex-col gap-xs text-label-md text-purple-light">
            <div className="flex justify-between">
              <span>Tickets ({ticketCount})</span>
              <span className="tabular-nums">{formatInrRaw(subtotalInr)}</span>
            </div>
            <div className="flex justify-between">
              <span>
                Fee ({feePercent}%) + GST ({gstPercent}%)
              </span>
              <span className="tabular-nums">{formatInrRaw(convenienceFeeInr + gstInr)}</span>
            </div>
            {cart.discountInr > 0 && (
              <div className="flex justify-between text-success">
                <span>Promo ({cart.promoCode})</span>
                <span className="tabular-nums">−{formatInrRaw(cart.discountInr)}</span>
              </div>
            )}
          </div>
          <div className="flex justify-between border-t border-navy-surface pt-sm">
            <span className="font-body text-purple-light">Payable Now</span>
            <span className="font-headline text-headline-md tabular-nums">
              {formatInrRaw(totalInr)}
            </span>
          </div>
          {!pendingOrder && (
            <button
              type="button"
              disabled={submitting}
              onClick={handlePay}
              className="w-full min-h-[48px] rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95 disabled:opacity-60"
            >
              {submitting ? 'Initiating Order...' : `Pay ${formatInrRaw(totalInr)}`}
            </button>
          )}
          <p className="font-label text-label-sm text-purple-light text-center">
            Instant scannable QR ticket issued immediately upon payment verification
          </p>
        </aside>
      </div>
    </div>
  );
}
