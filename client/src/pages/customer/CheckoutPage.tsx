import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import { ReservationTimerBanner } from '../../components/ui/ReservationTimerBanner';
import { CheckoutStepperBanner } from '../../components/booking/CheckoutStepperBanner';

export function CheckoutPage() {
  const {
    cart,
    setCart,
    clearCart,
    ticketCount,
    subtotalInr,
    convenienceFeeInr,
    gstInr,
    totalInr,
  } = useCart();
  const { user, loginWithToken } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState(cart.attendeeName || user?.name || '');
  const [email, setEmail] = useState(cart.attendeeEmail || user?.email || '');
  const [phone, setPhone] = useState(cart.attendeePhone || user?.phone || '');
  const [attendeeNames, setAttendeeNames] = useState<string[]>(() =>
    Array.from({ length: Math.max(1, ticketCount) }, (_, idx) =>
      idx === 0 ? cart.attendeeName || user?.name || '' : ''
    )
  );
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  // Single mobile OTP sign-in helper reusing primary mobile number (zero duplicated phone field)
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpMsg, setOtpMsg] = useState('');
  const [otpError, setOtpError] = useState('');

  useEffect(() => {
    if (!cart.event || ticketCount === 0) {
      navigate('/cart');
    }
  }, [cart.event, ticketCount]);

  useEffect(() => {
    if (user && !name) {
      setName(user.name);
      setEmail(user.email);
      setPhone(user.phone || '');
      setAttendeeNames((prev) => [user.name, ...prev.slice(1)]);
    }
  }, [user]);

  const sendOtpForPhone = async () => {
    setOtpError('');
    setOtpMsg('');
    if (!phone.trim() || phone.trim().length < 10) {
      setOtpError('Enter your 10-digit mobile number above first.');
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>('/auth/otp-request', {
        method: 'POST',
        body: JSON.stringify({ phone: phone.trim() }),
      });
      setOtpRequested(true);
      setOtpMsg(res.message);
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Unable to send OTP');
    }
  };

  const verifyOtp = async () => {
    setOtpError('');
    try {
      const res = await apiFetch<{ token: string; user: any }>('/auth/otp-verify', {
        method: 'POST',
        body: JSON.stringify({ phone: phone.trim(), otp: otpCode }),
      });
      loginWithToken(res.token, res.user);
      setOtpMsg('Signed in with OTP — Ghuru Coins enabled for this booking.');
      setOtpRequested(false);
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Invalid OTP');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCart((prev) => ({
      ...prev,
      attendeeName: name.trim(),
      attendeeEmail: email.trim(),
      attendeePhone: phone.trim(),
      attendees: attendeeNames.map((n, i) => ({
        name: n.trim() || name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        seat: prev.seats[i]?.seatId,
      })),
    }));
    navigate('/payment');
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
        currentStep={3}
        eventTitle={cart.event.title}
        title="Attendee & Contact Details"
        subtitle="Enter ticket holder information — QR passes will be delivered to this contact."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <div className="lg:col-span-8 flex flex-col gap-md">
          {user?.savedAttendees && user.savedAttendees.length > 0 && (
            <section className="bg-purple-light/60 border border-electric-purple/20 rounded-lg p-md flex flex-wrap items-center gap-xs">
              <span className="font-label text-label-sm uppercase text-electric-purple mr-xs">
                Saved Attendees:
              </span>
              {user.savedAttendees.map((sa, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setName(sa.name);
                    setEmail(sa.email);
                    setPhone(sa.phone);
                  }}
                  className="min-h-[36px] px-sm rounded-full bg-card-surface border border-border-line font-label text-label-md hover:border-electric-purple"
                >
                  {sa.name}
                </button>
              ))}
            </section>
          )}

          {/* Contact & Ticket Holder Form — Single Mobile Field */}
          <form
            onSubmit={handleSubmit}
            className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md"
          >
            <div>
              <h2 className="font-headline text-title-md text-main-text">Primary Ticket Contact</h2>
              <p className="font-body text-label-md text-muted-text">
                {user
                  ? 'Signed in — booking & QR passes will save directly to your account.'
                  : 'Checkout as guest, or optionally verify your mobile with OTP below to earn Ghuru Coins.'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-md text-main-text">Full Name *</span>
                <input
                  required
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter full name"
                  className="h-[52px] px-sm rounded-md border border-border-line"
                />
              </label>
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-md text-main-text">Mobile / WhatsApp *</span>
                <input
                  required
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 10-digit mobile number"
                  className="h-[52px] px-sm rounded-md border border-border-line"
                />
              </label>
              <label className="flex flex-col gap-micro md:col-span-2">
                <span className="font-label text-label-md text-main-text">Email for QR Ticket *</span>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter email address"
                  className="h-[52px] px-sm rounded-md border border-border-line"
                />
              </label>
            </div>

            {!user && (
              <div className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                <div className="flex flex-wrap items-center justify-between gap-xs">
                  <span className="font-label text-label-md text-main-text">
                    Want to sign in with Mobile OTP instead of checking out as guest?
                  </span>
                  {!otpRequested && (
                    <button
                      type="button"
                      onClick={sendOtpForPhone}
                      className="min-h-[38px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm"
                    >
                      Verify Mobile via OTP
                    </button>
                  )}
                </div>
                {otpRequested && (
                  <div className="flex flex-wrap gap-xs items-center">
                    <input
                      type="text"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="6-digit OTP"
                      className="h-[44px] px-sm rounded-md border border-border-line w-36 bg-card-surface"
                    />
                    <button
                      type="button"
                      onClick={verifyOtp}
                      className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md"
                    >
                      Confirm OTP
                    </button>
                  </div>
                )}
                {otpMsg && <p className="font-label text-label-sm text-electric-purple">{otpMsg}</p>}
                {otpError && <p className="font-label text-label-sm text-error">{otpError}</p>}
              </div>
            )}

            <div className="border-t border-border-line pt-md flex flex-col gap-sm">
              <h3 className="font-headline text-title-md text-main-text">Ticket Holders</h3>
              {Array.from({ length: ticketCount }).map((_, idx) => {
                const seatInfo = cart.seats[idx]?.seatId
                  ? `Seat ${cart.seats[idx].seatId} (${cart.seats[idx].tierName})`
                  : `Pass ${idx + 1}`;
                return (
                  <label key={idx} className="flex flex-col gap-micro">
                    <span className="font-label text-label-md text-muted-text">
                      Ticket {idx + 1} — {seatInfo}
                    </span>
                    <input
                      type="text"
                      value={attendeeNames[idx] || ''}
                      onChange={(e) => {
                        const next = [...attendeeNames];
                        next[idx] = e.target.value;
                        setAttendeeNames(next);
                      }}
                      placeholder={`Attendee ${idx + 1} full name (defaults to primary contact)`}
                      className="h-[48px] px-sm rounded-md border border-border-line"
                    />
                  </label>
                );
              })}
            </div>

            <label className="flex items-start gap-xs p-sm rounded-md bg-page-bg border border-border-line cursor-pointer">
              <input
                required
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-1 rounded text-electric-purple"
              />
              <span className="font-body text-label-md text-main-text">
                I agree to the{' '}
                <a href="/terms" target="_blank" rel="noreferrer" className="text-electric-purple underline">
                  Terms of Service
                </a>
                ,{' '}
                <a href="/privacy" target="_blank" rel="noreferrer" className="text-electric-purple underline">
                  Privacy Policy
                </a>
                , and{' '}
                <a href="/refund-policy" target="_blank" rel="noreferrer" className="text-electric-purple underline">
                  Refund &amp; Cancellation Policy
                </a>
                .
              </span>
            </label>

            <button
              type="submit"
              disabled={!acceptedTerms}
              className="w-full min-h-[48px] rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95 disabled:opacity-50"
            >
              Continue to Payment • {formatInrRaw(totalInr)}
            </button>
          </form>
        </div>

        {/* Order Summary */}
        <aside className="lg:col-span-4 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm sticky top-24">
          <h2 className="font-headline text-title-md text-main-text">Order Summary</h2>
          <p className="font-title text-label-lg text-main-text">{cart.event.title}</p>
          <p className="font-body text-label-md text-muted-text">
            {cart.sessionLabel} • {cart.event.venueName}
          </p>
          <div className="border-t border-border-line pt-sm flex flex-col gap-xs text-body-md">
            <div className="flex justify-between">
              <span className="text-muted-text">Tickets ({ticketCount})</span>
              <span className="tabular-nums">{formatInrRaw(subtotalInr)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-text">Convenience Fee + GST</span>
              <span className="tabular-nums">{formatInrRaw(convenienceFeeInr + gstInr)}</span>
            </div>
            {cart.discountInr > 0 && (
              <div className="flex justify-between text-success">
                <span>Promo ({cart.promoCode})</span>
                <span className="tabular-nums">−{formatInrRaw(cart.discountInr)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-border-line pt-sm font-headline text-title-md">
              <span>Total</span>
              <span className="tabular-nums">{formatInrRaw(totalInr)}</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
