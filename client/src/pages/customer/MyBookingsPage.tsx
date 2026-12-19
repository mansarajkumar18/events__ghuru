import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { BookingRecord } from '../../types';
import { formatInrRaw } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { EventImage } from '../../components/ui/EventImage';

export function MyBookingsPage() {
  const { user } = useAuth();
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refundMsg, setRefundMsg] = useState('');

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

  const requestRefund = async (bookingId: string) => {
    try {
      await apiFetch(`/bookings/${bookingId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Customer requested 24-hr policy cancellation' }),
      });
      setRefundMsg('Refund request submitted! Track status below.');
      load();
    } catch (err) {
      setRefundMsg(err instanceof Error ? err.message : 'Refund failed');
    }
  };

  if (!user) {
    return (
      <div className="max-w-container-max mx-auto px-sm md:px-md py-2xl">
        <EmptyState
          icon="confirmation_number"
          title="Sign in to view your bookings"
          message="Access your QR digital tickets, past bookings, and instant refund requests."
          ctaLabel="Login to Event Ghuru"
          ctaTo="/login"
        />
      </div>
    );
  }

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">My Bookings</h1>
        <p className="font-body text-body-md text-muted-text">
          Instant QR tickets, order receipts &amp; cancellation status
        </p>
      </div>

      {refundMsg && (
        <div className="p-sm rounded-md bg-purple-light text-electric-purple font-label text-label-md">
          {refundMsg}
        </div>
      )}

      {error && <ErrorRetry message={error} onRetry={load} />}

      {loading ? (
        <CardSkeleton count={2} />
      ) : bookings.length === 0 ? (
        <EmptyState
          icon="confirmation_number"
          title="No bookings yet"
          message="Your booked tickets and QR passes will appear right here."
          ctaLabel="Explore Events"
          ctaTo="/explore"
        />
      ) : (
        <div className="flex flex-col gap-md">
          {bookings.map((b) => (
            <article
              key={b.id}
              className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg flex flex-col md:flex-row md:items-center justify-between gap-md shadow-sm"
            >
              <div className="flex items-start gap-md">
                {b.event?.coverImage && (
                  <div className="w-24 rounded-md overflow-hidden shrink-0 hidden sm:block">
                    <EventImage
                      src={b.event.coverImage}
                      alt={b.eventTitle}
                      sizes="96px"
                    />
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
                    {b.tickets.length} Ticket(s) • Total {formatInrRaw(b.totalInr)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-xs shrink-0">
                <Link
                  to={`/ticket/${b.bookingCode}`}
                  className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center gap-xs"
                >
                  <span className="material-symbols-outlined text-[18px]">qr_code_2</span>
                  View QR Ticket
                </Link>
                {b.status === 'CONFIRMED' && (!b.refunds || b.refunds.length === 0) && (
                  <button
                    type="button"
                    onClick={() => requestRefund(b.id)}
                    className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-md hover:border-error hover:text-error"
                  >
                    Request Refund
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
    </div>
  );
}
