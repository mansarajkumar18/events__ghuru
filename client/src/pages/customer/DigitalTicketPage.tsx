import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import type { BookingRecord, EventDoc } from '../../types';
import { downloadEventIcs } from '../../lib/calendar';
import { QrCodeSvg } from '../../components/ui/QrCodeSvg';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';
import { EventImage } from '../../components/ui/EventImage';

export function DigitalTicketPage() {
  const { bookingCode } = useParams();
  const [booking, setBooking] = useState<BookingRecord | null>(null);
  const [event, setEvent] = useState<EventDoc | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<{ booking: BookingRecord; event: EventDoc }>(`/bookings/${bookingCode}`)
      .then((res) => {
        setBooking(res.booking);
        setEvent(res.event);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Ticket not found'))
      .finally(() => setLoading(false));
  }, [bookingCode]);

  if (loading) return <div className="max-w-container-max mx-auto p-md"><CardSkeleton count={1} /></div>;
  if (error || !booking) return <div className="max-w-container-max mx-auto p-md"><ErrorRetry message={error} onRetry={() => {}} /></div>;

  const ticket = booking.tickets[activeIdx] || booking.tickets[0];

  return (
    <div className="max-w-xl mx-auto px-sm py-xl flex flex-col gap-md">
      <div className="bg-deep-navy text-card-surface rounded-xl overflow-hidden shadow-2xl border border-navy-surface">
        {event && (
          <div className="relative h-44 w-full">
            <EventImage
              src={event.coverImage}
              alt={booking.eventTitle}
              category={event.category}
              eager
              aspectClass="h-44"
              className="w-full"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-deep-navy via-deep-navy/40 to-transparent" />
            <div className="absolute bottom-sm left-md right-md">
              <span className="px-xs py-micro rounded-full bg-electric-purple font-label text-label-sm uppercase">
                {booking.bookingCode}
              </span>
              <h1 className="font-headline text-title-md text-card-surface mt-micro">
                {booking.eventTitle}
              </h1>
            </div>
          </div>
        )}

        <div className="p-lg flex flex-col items-center gap-md">
          {booking.tickets.length > 1 && (
            <div className="flex flex-wrap gap-xs justify-center">
              {booking.tickets.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveIdx(i)}
                  className={`min-h-[36px] px-sm rounded-full font-label text-label-sm ${
                    i === activeIdx
                      ? 'bg-vibrant-orange text-deep-navy'
                      : 'bg-navy-surface text-purple-light'
                  }`}
                >
                  Pass {i + 1} ({t.seatLabel || t.tierName})
                </button>
              ))}
            </div>
          )}

          {ticket && (
            <>
              <div className="bg-card-surface p-md rounded-lg">
                <QrCodeSvg value={ticket.qrPayload} size={210} />
              </div>

              <div className="text-center flex flex-col gap-micro">
                <p className="font-price text-title-md text-card-surface tabular-nums">
                  {ticket.ticketCode}
                </p>
                <p className="font-body text-body-md text-purple-light">
                  {ticket.holderName} • {ticket.tierName}{' '}
                  {ticket.seatLabel ? `• Seat ${ticket.seatLabel}` : ''}
                </p>
                <div className="pt-xs">
                  <span
                    className={`inline-flex items-center gap-micro px-sm py-micro rounded-full font-label text-label-sm uppercase ${
                      ticket.status === 'VALID'
                        ? 'bg-success text-deep-navy'
                        : 'bg-warning text-deep-navy'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-deep-navy/70" aria-hidden="true" />
                    {ticket.status === 'VALID' ? 'Ready for Gate Scan' : ticket.status}
                  </span>
                </div>
              </div>
            </>
          )}

          <div className="w-full border-t border-dashed border-card-surface/20 pt-md grid grid-cols-2 gap-sm text-left">
            <div>
              <span className="font-label text-label-sm uppercase text-purple-light">Date &amp; Time</span>
              <p className="font-body text-label-md mt-micro tabular-nums">{booking.sessionLabel}</p>
            </div>
            <div>
              <span className="font-label text-label-sm uppercase text-purple-light">Venue</span>
              <p className="font-body text-label-md mt-micro">{booking.venueName}</p>
            </div>
          </div>

          <div className="w-full flex flex-wrap gap-xs pt-xs">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 min-h-[44px] px-md rounded-md bg-card-surface text-deep-navy font-label text-label-md inline-flex items-center justify-center gap-xs"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">download</span>
              Download / Print Ticket
            </button>
            <button
              type="button"
              onClick={() => downloadEventIcs(booking, event)}
              className="min-h-[44px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-card-surface font-label text-label-md inline-flex items-center gap-xs"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">calendar_add_on</span>
              Add .ics
            </button>
            <Link
              to="/my-bookings"
              className="min-h-[44px] px-md rounded-md bg-navy-surface text-purple-light font-label text-label-md inline-flex items-center justify-center"
            >
              Manage Ticket
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
