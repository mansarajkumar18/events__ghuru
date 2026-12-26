import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { BookingRecord } from '../../types';
import { formatDateTime, formatInrRaw } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { EventImage } from '../../components/ui/EventImage';

type BookingTab = 'ALL' | 'UPCOMING' | 'PAST' | 'CANCELLED';

function classifyBooking(b: BookingRecord): Exclude<BookingTab, 'ALL'> {
  if (b.status === 'CANCELLED' || b.status === 'REFUNDED') return 'CANCELLED';
  if (b.refunds?.some((r) => r.status === 'PROCESSED')) return 'CANCELLED';
  if (b.event?.startAt && new Date(b.event.startAt) <= new Date()) return 'PAST';
  return 'UPCOMING';
}

export function MyBookingsPage() {
  const { user } = useAuth();
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [activeTab, setActiveTab] = useState<BookingTab>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refundMsg, setRefundMsg] = useState('');

  const [invoiceBooking, setInvoiceBooking] = useState<BookingRecord | null>(null);
  const [refundTarget, setRefundTarget] = useState<BookingRecord | null>(null);
  const [refundReason, setRefundReason] = useState('Change of plans');
  const [refundBusy, setRefundBusy] = useState(false);

  const load = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ bookings: BookingRecord[] }>('/bookings/my');
      setBookings(res.bookings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load bookings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [user?.id]);

  // Allow Escape key to close Invoice or Refund modal cleanly
  useEffect(() => {
    if (!invoiceBooking && !refundTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInvoiceBooking(null);
        setRefundTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [invoiceBooking, refundTarget]);

  const confirmRefundRequest = async () => {
    if (!refundTarget) return;
    setRefundBusy(true);
    setRefundMsg('');
    try {
      await apiFetch(`/bookings/${refundTarget.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason: refundReason.trim() || 'Customer requested cancellation' }),
      });
      setRefundMsg(
        `Refund request submitted for ${refundTarget.bookingCode}. Track status below.`
      );
      setRefundTarget(null);
      await load();
    } catch (err) {
      setRefundMsg(err instanceof Error ? err.message : 'Refund request failed');
    } finally {
      setRefundBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-container-max mx-auto px-sm md:px-md py-2xl">
        <EmptyState
          icon="confirmation_number"
          title="Sign in to view your bookings"
          message="Access your QR digital tickets, GST invoices, and self-serve cancellation requests."
          ctaLabel="Login to Event Ghuru"
          ctaTo="/login?returnTo=/my-bookings"
        />
      </div>
    );
  }

  const upcomingCount = bookings.filter((b) => classifyBooking(b) === 'UPCOMING').length;
  const pastCount = bookings.filter((b) => classifyBooking(b) === 'PAST').length;
  const cancelledCount = bookings.filter((b) => classifyBooking(b) === 'CANCELLED').length;
  const filtered =
    activeTab === 'ALL' ? bookings : bookings.filter((b) => classifyBooking(b) === activeTab);

  return (
    <div className="eg-page-enter">
      {/* Midnight Bookings Hero Banner (Phase 1–12 Consistency) */}
      <section className="relative overflow-hidden bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-0 h-64 w-64 rounded-full bg-electric-purple/20 blur-3xl"
        />
        <div className="relative max-w-container-max mx-auto px-sm md:px-md py-lg lg:py-xl flex flex-col gap-md">
          <div className="flex flex-wrap items-end justify-between gap-sm">
            <div>
              <span className="px-sm py-micro rounded-full bg-card-surface/10 border border-card-surface/15 text-purple-light font-label text-label-sm uppercase inline-block">
                Ticket Wallet
              </span>
              <h1 className="font-headline text-display-lg-mobile md:text-headline-lg text-card-surface mt-xs">
                My Bookings
              </h1>
              <p className="font-body text-body-md text-purple-light mt-micro">
                Manage your event experiences in one place — QR passes, GST invoices &amp; refunds.
              </p>
            </div>
            <div className="flex flex-wrap gap-xs">
              <Link
                to="/groups"
                className="min-h-[44px] px-sm rounded-full bg-card-surface/10 border border-card-surface/15 font-label text-label-sm text-card-surface inline-flex items-center gap-micro hover:bg-card-surface/20 transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  groups
                </span>
                Group Passes
              </Link>
              <Link
                to="/wishlist"
                className="min-h-[44px] px-sm rounded-full bg-card-surface/10 border border-card-surface/15 font-label text-label-sm text-card-surface inline-flex items-center hover:bg-card-surface/20 transition-colors"
              >
                Wishlist
              </Link>
              <Link
                to="/profile"
                className="min-h-[44px] px-sm rounded-full bg-card-surface/10 border border-card-surface/15 font-label text-label-sm text-card-surface inline-flex items-center hover:bg-card-surface/20 transition-colors"
              >
                Coins &amp; Alerts
              </Link>
            </div>
          </div>

          {!loading && (
            <div className="flex flex-wrap gap-xs">
              <span className="px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/15 font-label text-label-sm text-card-surface tabular-nums">
                Total: {bookings.length}
              </span>
              <span className="px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/15 font-label text-label-sm text-card-surface tabular-nums">
                Upcoming: {upcomingCount}
              </span>
              <span className="px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/15 font-label text-label-sm text-card-surface tabular-nums">
                Past: {pastCount}
              </span>
              <span className="px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/15 font-label text-label-sm text-card-surface tabular-nums">
                Cancelled / Refunded: {cancelledCount}
              </span>
            </div>
          )}
        </div>
      </section>

      <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
        {/* Tabs */}
        <div className="flex flex-wrap gap-xs border-b border-border-line pb-sm" role="tablist" aria-label="Filter bookings">
          {(
            [
              ['ALL', `All Bookings (${bookings.length})`],
              ['UPCOMING', `Upcoming (${upcomingCount})`],
              ['PAST', `Past (${pastCount})`],
              ['CANCELLED', `Cancelled / Refunded (${cancelledCount})`],
            ] as Array<[BookingTab, string]>
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => setActiveTab(tab)}
              className={`min-h-[44px] px-md rounded-full font-label text-label-md tabular-nums transition-colors motion-reduce:transition-none ${
                activeTab === tab
                  ? 'bg-deep-navy text-card-surface'
                  : 'bg-card-surface border border-border-line text-main-text hover:border-electric-purple'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

      {refundMsg && (
        <div
          role="status"
          className="p-sm rounded-md bg-purple-light text-electric-purple font-label text-label-md"
        >
          {refundMsg}
        </div>
      )}

      {error && <ErrorRetry message={error} onRetry={load} />}

      {loading ? (
        <CardSkeleton count={2} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="confirmation_number"
          title={
            activeTab === 'ALL'
              ? 'No bookings yet'
              : activeTab === 'UPCOMING'
                ? 'No upcoming bookings yet'
                : activeTab === 'PAST'
                  ? 'No past events yet'
                  : 'No cancelled or refunded bookings'
          }
          message={
            activeTab === 'ALL' || activeTab === 'UPCOMING'
              ? 'Your booked tickets and scannable QR passes will appear right here.'
              : 'Bookings in this category will show here automatically.'
          }
          ctaLabel="Explore Events"
          ctaTo="/explore"
        />
      ) : (
        <div className="flex flex-col gap-md">
          {filtered.map((b) => (
            <article
              key={b.id}
              className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg flex flex-col md:flex-row md:items-center justify-between gap-md shadow-sm"
            >
              <div className="flex items-start gap-md">
                {b.event?.coverImage && (
                  <div className="w-24 rounded-md overflow-hidden shrink-0 hidden sm:block">
                    <EventImage src={b.event.coverImage} alt={b.eventTitle} sizes="96px" />
                  </div>
                )}
                <div className="flex flex-col gap-micro">
                  <div className="flex flex-wrap items-center gap-xs">
                    <span className="font-label text-label-sm uppercase text-electric-purple tabular-nums">
                      {b.bookingCode}
                    </span>
                    <StatusPill
                      label={b.status}
                      tone={
                        b.status === 'CONFIRMED'
                          ? 'success'
                          : b.status === 'REFUNDED'
                            ? 'purple'
                            : 'warning'
                      }
                    />
                  </div>
                  <h2 className="font-title text-title-md text-main-text">{b.eventTitle}</h2>
                  <p className="font-body text-body-md text-muted-text">
                    {b.sessionLabel} • {b.venueName}, {b.city}
                  </p>
                  <p className="font-label text-label-md text-main-text tabular-nums">
                    {b.tickets.length} Ticket{b.tickets.length === 1 ? '' : 's'} • Total{' '}
                    {formatInrRaw(b.totalInr)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-xs shrink-0">
                <Link
                  to={`/ticket/${b.bookingCode}`}
                  className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center gap-xs"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    qr_code_2
                  </span>
                  View QR Ticket
                </Link>
                <button
                  type="button"
                  onClick={() => setInvoiceBooking(b)}
                  className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-md inline-flex items-center gap-micro hover:border-electric-purple"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    receipt_long
                  </span>
                  Invoice
                </button>
                {b.status === 'CONFIRMED' &&
                  classifyBooking(b) === 'UPCOMING' &&
                  (!b.refunds || b.refunds.length === 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setRefundReason('Change of plans');
                        setRefundTarget(b);
                      }}
                      className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-md hover:border-error hover:text-error"
                    >
                      Cancel / Refund
                    </button>
                  )}
                {b.refunds && b.refunds.length > 0 && (
                  <StatusPill label={`Refund ${b.refunds[0].status}`} tone="warning" />
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Printable Invoice Modal */}
      {invoiceBooking && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Invoice for ${invoiceBooking.bookingCode}`}
          className="fixed inset-0 z-50 bg-deep-navy/60 flex items-center justify-center p-sm"
        >
          <div className="bg-card-surface border border-border-line rounded-xl max-w-lg w-full p-lg flex flex-col gap-md shadow-2xl">
            <div className="flex items-start justify-between gap-sm">
              <div>
                <p className="font-label text-label-sm uppercase text-electric-purple">
                  Booking Receipt &amp; Tax Breakup
                </p>
                <h2 className="font-headline text-headline-md text-main-text tabular-nums">
                  {invoiceBooking.bookingCode}
                </h2>
                <p className="font-body text-label-sm text-muted-text">
                  Issued {formatDateTime(invoiceBooking.createdAt)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close invoice"
                onClick={() => setInvoiceBooking(null)}
                className="w-9 h-9 rounded-full bg-page-bg inline-flex items-center justify-center"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="p-sm rounded-md bg-page-bg border border-border-line text-label-md">
              <p className="font-title text-main-text">{invoiceBooking.eventTitle}</p>
              <p className="text-muted-text">
                {invoiceBooking.sessionLabel} • {invoiceBooking.venueName}, {invoiceBooking.city}
              </p>
              <p className="text-muted-text mt-micro">
                Attendee: {invoiceBooking.attendeeName} ({invoiceBooking.attendeeEmail})
              </p>
            </div>

            <div className="flex flex-col gap-xs text-body-md border-t border-border-line pt-sm tabular-nums">
              <div className="flex justify-between">
                <span className="text-muted-text">
                  Subtotal ({invoiceBooking.tickets.length} ticket
                  {invoiceBooking.tickets.length === 1 ? '' : 's'})
                </span>
                <span>{formatInrRaw(invoiceBooking.subtotalInr)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-text">Platform Convenience Fee</span>
                <span>{formatInrRaw(invoiceBooking.convenienceFeeInr)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-text">GST on Convenience Fee</span>
                <span>{formatInrRaw(invoiceBooking.gstInr)}</span>
              </div>
              {invoiceBooking.discountInr > 0 && (
                <div className="flex justify-between text-success">
                  <span>Promo Discount ({invoiceBooking.promoCode})</span>
                  <span>−{formatInrRaw(invoiceBooking.discountInr)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-border-line pt-xs font-headline text-title-md">
                <span>Total Paid</span>
                <span>{formatInrRaw(invoiceBooking.totalInr)}</span>
              </div>
            </div>

            <p className="font-label text-label-sm text-muted-text">
              Payment Ref: {invoiceBooking.payments[0]?.txnRef || '—'} • Entity GSTIN finalized pending legal review.
            </p>

            <div className="flex gap-xs">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center justify-center gap-xs"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  print
                </span>
                Print / Save PDF
              </button>
              <button
                type="button"
                onClick={() => setInvoiceBooking(null)}
                className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line font-label text-label-md"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Refund Confirmation Preview Modal */}
      {refundTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Cancellation and Refund Request"
          className="fixed inset-0 z-50 bg-deep-navy/60 flex items-center justify-center p-sm"
        >
          <div className="bg-card-surface border border-border-line rounded-xl max-w-md w-full p-lg flex flex-col gap-md shadow-2xl">
            <h2 className="font-headline text-headline-md text-main-text">
              Cancel &amp; Request Refund
            </h2>
            <p className="font-body text-body-md text-muted-text">
              Policy for <strong>{refundTarget.eventTitle}</strong>:{' '}
              {refundTarget.event?.refundPolicy ||
                'Free cancellation review up to 24 hrs before showtime.'}
            </p>
            <div className="p-sm rounded-md bg-purple-light/60 border border-electric-purple/25 flex justify-between items-center tabular-nums">
              <span className="font-label text-label-md text-main-text">
                Requested Refund Amount
              </span>
              <span className="font-headline text-title-md text-electric-purple">
                {formatInrRaw(refundTarget.totalInr)}
              </span>
            </div>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Reason for cancellation
              </span>
              <input
                type="text"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                className="h-[44px] px-sm rounded-md border border-border-line"
              />
            </label>
            <div className="flex gap-xs">
              <button
                type="button"
                disabled={refundBusy}
                onClick={confirmRefundRequest}
                className="flex-1 min-h-[44px] px-md rounded-md bg-error text-card-surface font-label text-label-md"
              >
                {refundBusy ? 'Submitting...' : 'Confirm Refund Request'}
              </button>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line font-label text-label-md"
              >
                Keep Ticket
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
