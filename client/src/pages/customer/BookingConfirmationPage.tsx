import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import type { BookingRecord, EventDoc } from '../../types';
import { formatInrRaw } from '../../lib/format';
import { downloadEventIcs } from '../../lib/calendar';
import { computeRefundPreview } from '../../lib/refundPreview';
import { QrCodeSvg } from '../../components/ui/QrCodeSvg';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';

export function BookingConfirmationPage() {
  const { bookingCode } = useParams();
  const [booking, setBooking] = useState<BookingRecord | null>(null);
  const [event, setEvent] = useState<EventDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ booking: BookingRecord; event: EventDoc }>(`/bookings/${bookingCode}`);
      setBooking(res.booking);
      setEvent(res.event);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load confirmation');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [bookingCode]);

  if (loading) return <div className="max-w-container-max mx-auto p-md"><CardSkeleton count={1} /></div>;
  if (error || !booking) return <div className="max-w-container-max mx-auto p-md"><ErrorRetry message={error || 'Not found'} onRetry={load} /></div>;

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div className="bg-gradient-to-r from-deep-navy via-navy-surface to-electric-purple text-card-surface rounded-lg p-xl flex flex-col md:flex-row items-center justify-between gap-lg">
        <div className="flex flex-col gap-xs">
          <span className="inline-flex items-center gap-xs px-sm py-micro rounded-full bg-success text-deep-navy font-label text-label-sm uppercase w-fit">
            Booking Confirmed
          </span>
          <h1 className="font-headline text-display-lg-mobile md:text-headline-lg">
            You&apos;re going!
          </h1>
          <p className="font-body text-body-lg text-purple-light">
            Booking ID <strong className="text-card-surface tabular-nums">{booking.bookingCode}</strong> • Digital QR ticket issued for{' '}
            <strong className="text-card-surface">{booking.attendeeEmail}</strong>
          </p>
          <div className="flex flex-wrap gap-sm pt-sm">
            <Link
              to={`/ticket/${booking.bookingCode}`}
              className="min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center gap-xs"
            >
              <span className="material-symbols-outlined" aria-hidden="true">qr_code_2</span>
              Open QR Digital Ticket
            </Link>
            <button
              type="button"
              onClick={() => downloadEventIcs(booking, event)}
              className="min-h-[48px] px-md rounded-md bg-card-surface text-deep-navy font-label text-label-md inline-flex items-center gap-xs"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">calendar_add_on</span>
              Add to Calendar (.ics)
            </button>
            <Link
              to="/my-bookings"
              className="min-h-[48px] px-md rounded-md bg-card-surface/15 text-card-surface font-label text-label-lg inline-flex items-center"
            >
              All My Bookings
            </Link>
          </div>
        </div>
        {booking.tickets[0] && (
          <div className="bg-card-surface p-sm rounded-lg">
            <QrCodeSvg value={booking.tickets[0].qrPayload} size={150} />
          </div>
        )}
      </div>

      <section className="bg-card-surface border border-border-line rounded-lg p-lg grid grid-cols-1 md:grid-cols-3 gap-md">
        <div>
          <span className="font-label text-label-sm uppercase text-muted-text">Event</span>
          <h2 className="font-title text-title-md text-main-text mt-micro">{booking.eventTitle}</h2>
          <p className="font-body text-body-md text-muted-text">{booking.venueName}, {booking.city}</p>
        </div>
        <div>
          <span className="font-label text-label-sm uppercase text-muted-text">Session &amp; Passes</span>
          <p className="font-title text-label-lg text-main-text mt-micro">{booking.sessionLabel}</p>
          <p className="font-body text-body-md text-muted-text tabular-nums">
            {booking.tickets.length} Ticket{booking.tickets.length === 1 ? '' : 's'} •{' '}
            {booking.tickets.map((t) => t.seatLabel || t.tierName).join(', ')}
          </p>
        </div>
        <div>
          <span className="font-label text-label-sm uppercase text-muted-text">Amount Paid</span>
          <p className="font-price text-headline-md text-main-text mt-micro tabular-nums">
            {formatInrRaw(booking.totalInr)}
          </p>
          <p className="font-label text-label-sm text-success">
            {booking.payments[0]?.provider || 'Razorpay UPI'} • {booking.payments[0]?.txnRef}
          </p>
        </div>
      </section>

      {/* Itemized GST Invoice Summary */}
      <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <div>
            <span className="font-label text-label-sm uppercase text-purple-deep">
              Tax Invoice • INV-{booking.bookingCode}
            </span>
            <h2 className="font-title text-title-md text-main-text">No-Surprise Price Breakup</h2>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[44px] px-md rounded-md border border-border-line bg-page-bg font-label text-label-md text-main-text inline-flex items-center gap-xs hover:border-electric-purple"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              print
            </span>
            Print / Save Invoice
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-md text-body-md">
          <div className="space-y-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-secondary-text">Tickets Subtotal ({booking.tickets.length})</span>
              <span className="font-price text-main-text">{formatInrRaw(booking.subtotalInr)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-secondary-text">Convenience Fee</span>
              <span className="font-price text-main-text">{formatInrRaw(booking.convenienceFeeInr)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-secondary-text">GST (on fee)</span>
              <span className="font-price text-main-text">{formatInrRaw(booking.gstInr)}</span>
            </div>
            {booking.discountInr > 0 && (
              <div className="flex justify-between text-success">
                <span>Promo Discount{booking.promoCode ? ` (${booking.promoCode})` : ''}</span>
                <span className="font-price">−{formatInrRaw(booking.discountInr)}</span>
              </div>
            )}
            <div className="flex justify-between pt-xs border-t border-border-line font-title text-title-md text-main-text">
              <span>Total Paid</span>
              <span className="font-price">{formatInrRaw(booking.totalInr)}</span>
            </div>
          </div>

          <div className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
            <span className="font-label text-label-sm uppercase text-secondary-text">
              Cancellation &amp; Refund Preview
            </span>
            <p className="font-body text-body-sm text-main-text">
              {
                computeRefundPreview({
                  startAt: event?.startAt,
                  refundPolicy: event?.refundPolicy,
                  totalInr: booking.totalInr,
                  subtotalInr: booking.subtotalInr,
                }).summary
              }
            </p>
            <Link
              to={`/ticket/${booking.bookingCode}`}
              className="font-label text-label-sm text-purple-deep hover:underline w-fit"
            >
              Open pass to transfer free to a friend →
            </Link>
          </div>
        </div>
      </section>

      {event && (
        <div className="flex flex-wrap justify-between items-center gap-sm">
          <Link to="/explore" className="font-label text-label-lg text-electric-purple hover:underline">
            Discover More Events in {booking.city} →
          </Link>
          <Link to="/my-bookings" className="font-label text-label-md text-muted-text hover:text-main-text">
            Manage or Request Refund →
          </Link>
        </div>
      )}
    </div>
  );
}
