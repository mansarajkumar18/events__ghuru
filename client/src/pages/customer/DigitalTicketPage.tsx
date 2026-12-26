import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import type { BookingRecord, EventDoc } from '../../types';
import { downloadEventIcs } from '../../lib/calendar';
import { computeRefundPreview } from '../../lib/refundPreview';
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
  const [showTransfer, setShowTransfer] = useState(false);
  const [recipientName, setRecipientName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferMsg, setTransferMsg] = useState('');
  const [transferErr, setTransferErr] = useState('');
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);
  const [fullscreenQr, setFullscreenQr] = useState(false);

  useEffect(() => {
    if (!fullscreenQr) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreenQr(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreenQr]);

  useEffect(() => {
    const cacheKey = `eg_offline_ticket_${bookingCode}`;
    apiFetch<{ booking: BookingRecord; event: EventDoc }>(`/bookings/${bookingCode}`)
      .then((res) => {
        setBooking(res.booking);
        setEvent(res.event);
        setUsingOfflineCache(false);
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ booking: res.booking, event: res.event, cachedAt: new Date().toISOString() }));
        } catch {
          // ignore storage quota errors
        }
      })
      .catch((err) => {
        try {
          const cached = localStorage.getItem(cacheKey);
          if (cached) {
            const parsed = JSON.parse(cached) as { booking: BookingRecord; event: EventDoc };
            if (parsed?.booking) {
              setBooking(parsed.booking);
              setEvent(parsed.event);
              setUsingOfflineCache(true);
              return;
            }
          }
        } catch {
          // ignore malformed cache
        }
        setError(err instanceof Error ? err.message : 'Ticket not found');
      })
      .finally(() => setLoading(false));
  }, [bookingCode]);

  if (loading) return <div className="max-w-container-max mx-auto p-md"><CardSkeleton count={1} /></div>;
  if (error || !booking) return <div className="max-w-container-max mx-auto p-md"><ErrorRetry message={error} onRetry={() => {}} /></div>;

  const ticket = booking.tickets[activeIdx] || booking.tickets[0];
  const refundPreview = computeRefundPreview({
    startAt: event?.startAt,
    refundPolicy: event?.refundPolicy,
    totalInr: booking.totalInr,
    subtotalInr: booking.subtotalInr,
  });

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket) return;
    setTransferBusy(true);
    setTransferMsg('');
    setTransferErr('');
    try {
      const res = await apiFetch<{
        transferred: boolean;
        ticket: { id: string; holderName: string; qrPayload: string };
        recipientName: string;
        recipientEmail: string;
      }>(`/bookings/tickets/${ticket.id}/transfer`, {
        method: 'POST',
        body: JSON.stringify({ recipientName, recipientEmail }),
      });
      setBooking((prev) =>
        prev
          ? {
              ...prev,
              tickets: prev.tickets.map((t) =>
                t.id === res.ticket.id
                  ? { ...t, holderName: res.ticket.holderName, qrPayload: res.ticket.qrPayload }
                  : t
              ),
            }
          : prev
      );
      setTransferMsg(
        `Transferred to ${res.recipientName} (${res.recipientEmail}). A new QR code has been issued and the old QR is now invalid.`
      );
      setRecipientName('');
      setRecipientEmail('');
    } catch (err) {
      setTransferErr(err instanceof Error ? err.message : 'Unable to transfer ticket.');
    } finally {
      setTransferBusy(false);
    }
  };

  return (
    <div className="w-full max-w-container-max mx-auto px-sm md:px-md py-lg lg:py-xl flex flex-col gap-md eg-page-enter">
      <div className="bg-gradient-to-b from-midnight via-deep-navy to-navy-surface text-card-surface rounded-xl overflow-hidden shadow-lg border border-card-surface/10 grid grid-cols-1 lg:grid-cols-12">
        {/* Left/Main Column: Event Banner + Details + Actions */}
        <div className="lg:col-span-7 flex flex-col min-w-0">
        {event && (
          <div className="relative h-52 sm:h-60 lg:h-64 w-full shrink-0">
            <EventImage
              src={event.coverImage}
              alt={booking.eventTitle}
              category={event.category}
              eager
              aspectClass="h-52 sm:h-60 lg:h-64"
              className="w-full"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-deep-navy via-deep-navy/45 to-transparent" />
            <div className="absolute bottom-md left-md right-md">
              <div className="flex flex-wrap items-center gap-xs">
                <span className="px-xs py-micro rounded-full bg-electric-purple font-label text-label-sm uppercase">
                  {booking.bookingCode}
                </span>
                {usingOfflineCache && (
                  <span className="px-xs py-micro rounded-full bg-warning text-deep-navy font-label text-label-sm uppercase">
                    Offline Copy
                  </span>
                )}
              </div>
              <h1 className="font-headline text-headline-md md:text-headline-lg text-card-surface mt-micro">
                {booking.eventTitle}
              </h1>
            </div>
          </div>
        )}

        <div className="p-md md:p-lg flex flex-col gap-md flex-1">
          <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-sm text-left">
            <div className="p-sm rounded-md bg-navy-surface/70 border border-card-surface/10">
              <span className="font-label text-label-sm uppercase text-purple-light">Date &amp; Time</span>
              <p className="font-body text-body-md mt-micro tabular-nums text-card-surface">{booking.sessionLabel}</p>
            </div>
            <div className="p-sm rounded-md bg-navy-surface/70 border border-card-surface/10">
              <span className="font-label text-label-sm uppercase text-purple-light">Venue</span>
              <p className="font-body text-body-md mt-micro text-card-surface">{booking.venueName}, {booking.city}</p>
            </div>
          </div>

          <div className="w-full flex flex-wrap gap-xs">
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

          {/* Refund window preview */}
          <div className="w-full p-sm rounded-md bg-navy-surface/80 border border-card-surface/10 text-left flex flex-col gap-micro">
            <span className="font-label text-label-sm uppercase text-purple-light">
              Refund Policy Preview
            </span>
            <p className="font-body text-body-sm text-card-surface">{refundPreview.summary}</p>
          </div>

          {/* Live Day Companion — Leave-by estimate, gate/transit/parking, directions & support */}
          <div className="w-full p-sm rounded-md bg-navy-surface/80 border border-card-surface/15 text-left flex flex-col gap-xs">
            <div className="flex items-center justify-between gap-xs">
              <span className="font-label text-label-sm uppercase text-vibrant-orange inline-flex items-center gap-micro">
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  explore
                </span>
                Live Day Companion
              </span>
              <span className="font-label text-label-sm text-purple-light">Offline QR ready</span>
            </div>
            <p className="font-body text-body-sm text-card-surface">
              <strong>Suggested arrival (estimate):</strong> Plan to arrive 45–60 min before showtime for smooth QR scanning and security checks.
            </p>
            {event?.transitInfo && (
              <div className="text-caption text-purple-light space-y-micro">
                {event.transitInfo.metro && <p>Transit: {event.transitInfo.metro}</p>}
                {event.transitInfo.parking && <p>Parking: {event.transitInfo.parking}</p>}
                {event.transitInfo.gatePolicy && <p>Gate: {event.transitInfo.gatePolicy}</p>}
              </div>
            )}
            <div className="flex flex-wrap gap-xs pt-micro">
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  `${booking.venueName}, ${booking.city}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-sm rounded-md bg-card-surface text-deep-navy font-label text-label-sm inline-flex items-center gap-micro"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  directions
                </span>
                Get Directions
              </a>
              <Link
                to="/reviews"
                className="min-h-[44px] px-sm rounded-md bg-deep-navy border border-card-surface/20 text-card-surface font-label text-label-sm inline-flex items-center"
              >
                Post-Event Review
              </Link>
              <Link
                to="/help"
                className="min-h-[44px] px-sm rounded-md bg-deep-navy border border-card-surface/20 text-purple-light font-label text-label-sm inline-flex items-center"
              >
                Gate Help
              </Link>
            </div>
          </div>

          {/* Free Ticket Transfer */}
          {ticket && ticket.status === 'VALID' && (
            <div className="w-full border-t border-card-surface/15 pt-sm flex flex-col gap-xs">
              <div className="flex flex-wrap items-center justify-between gap-xs">
                <button
                  type="button"
                  aria-expanded={showTransfer}
                  onClick={() => {
                    setShowTransfer((v) => !v);
                    setTransferErr('');
                    setTransferMsg('');
                  }}
                  className="min-h-[44px] px-sm rounded-md bg-navy-surface border border-card-surface/20 font-label text-label-sm text-card-surface inline-flex items-center gap-micro hover:border-electric-purple"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    swap_horiz
                  </span>
                  {showTransfer ? 'Close Transfer' : 'Free Transfer to Friend'}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Pass for ${booking.eventTitle} (${booking.bookingCode}) at ${booking.venueName} — ${booking.sessionLabel}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-sm rounded-md bg-navy-surface border border-card-surface/20 font-label text-label-sm text-success inline-flex items-center gap-micro hover:border-success"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    chat
                  </span>
                  Share via WhatsApp
                </a>
              </div>

              {showTransfer && (
                <form onSubmit={handleTransfer} className="p-sm rounded-md bg-navy-surface border border-card-surface/15 flex flex-col gap-xs">
                  <p className="font-body text-caption text-purple-light">
                    Transferring rotates this pass&apos;s QR code immediately. The old QR will no longer scan at the gate.
                  </p>
                  <input
                    type="text"
                    required
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Recipient full name"
                    aria-label="Recipient full name"
                    className="min-h-[42px] px-sm rounded-md bg-card-surface text-main-text text-body-md"
                  />
                  <input
                    type="email"
                    required
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder="Recipient email"
                    aria-label="Recipient email"
                    className="min-h-[42px] px-sm rounded-md bg-card-surface text-main-text text-body-md"
                  />
                  <button
                    type="submit"
                    disabled={transferBusy}
                    className="min-h-[42px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:bg-purple-deep disabled:opacity-60"
                  >
                    {transferBusy ? 'Transferring...' : 'Confirm Free Transfer'}
                  </button>
                  {(transferMsg || transferErr) && (
                    <p
                      role="status"
                      className={`font-body text-body-sm ${transferErr ? 'text-warning' : 'text-success'}`}
                    >
                      {transferErr || transferMsg}
                    </p>
                  )}
                </form>
              )}
            </div>
          )}
        </div>
        </div>

        {/* Right Column (Desktop Stub): High-Contrast QR Pass + Switcher */}
        <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-dashed border-card-surface/20 bg-navy-surface/35 p-lg flex flex-col items-center justify-center gap-md">
          {booking.tickets.length > 1 && (
            <div className="flex flex-wrap gap-xs justify-center">
              {booking.tickets.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveIdx(i)}
                  className={`min-h-[44px] px-sm rounded-full font-label text-label-sm transition-colors ${
                    i === activeIdx
                      ? 'bg-vibrant-orange text-deep-navy'
                      : 'bg-navy-surface text-purple-light hover:bg-card-surface/10'
                  }`}
                >
                  Pass {i + 1} ({t.seatLabel || t.tierName})
                </button>
              ))}
            </div>
          )}

          {ticket && (
            <>
              <button
                type="button"
                onClick={() => setFullscreenQr(true)}
                aria-label="Open fullscreen QR code for gate scanning"
                className={`bg-card-surface p-md rounded-xl shadow-lg transition-transform hover:scale-[1.02] active:scale-[0.98] motion-reduce:transition-none ${
                  ticket.status === 'VALID' ? '' : 'opacity-60 grayscale'
                }`}
              >
                <QrCodeSvg value={ticket.qrPayload} size={230} />
              </button>

              <div className="text-center flex flex-col gap-micro max-w-xs">
                <p className="font-price text-title-md text-card-surface tabular-nums">
                  {ticket.ticketCode}
                </p>
                <p className="font-body text-body-md text-purple-light">
                  {ticket.holderName} • {ticket.tierName}{' '}
                  {ticket.seatLabel ? `• Seat ${ticket.seatLabel}` : ''}
                </p>
                <div className="pt-xs flex flex-wrap items-center justify-center gap-xs">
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
                  {ticket.status === 'VALID' && (
                    <button
                      type="button"
                      onClick={() => setFullscreenQr(true)}
                      className="min-h-[36px] px-sm rounded-full bg-card-surface/10 border border-card-surface/20 font-label text-label-sm text-card-surface inline-flex items-center gap-micro hover:bg-card-surface/20"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        fullscreen
                      </span>
                      Fullscreen QR
                    </button>
                  )}
                </div>
                <p className="font-body text-caption text-purple-light/85 pt-micro">
                  {ticket.status === 'VALID'
                    ? 'Tap QR to enlarge and raise screen brightness at the entry gate.'
                    : 'This ticket is no longer valid for new gate entry.'}
                </p>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Fullscreen High-Contrast Gate QR Modal */}
      {fullscreenQr && ticket && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Fullscreen QR code for ${ticket.ticketCode}`}
          onClick={() => setFullscreenQr(false)}
          className="fixed inset-0 z-50 bg-midnight/95 backdrop-blur-sm flex flex-col items-center justify-center p-md gap-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card-surface text-main-text rounded-xl p-lg flex flex-col items-center gap-md shadow-2xl max-w-sm w-full"
          >
            <div className="w-full flex items-center justify-between gap-sm">
              <div className="min-w-0">
                <p className="font-label text-label-sm uppercase text-purple-deep truncate">
                  {booking.bookingCode}
                </p>
                <h2 className="font-headline text-title-md truncate">{booking.eventTitle}</h2>
              </div>
              <button
                type="button"
                aria-label="Close fullscreen QR"
                onClick={() => setFullscreenQr(false)}
                className="w-[44px] h-[44px] rounded-full bg-page-bg text-main-text inline-flex items-center justify-center shrink-0"
              >
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>

            <div className={ticket.status === 'VALID' ? '' : 'opacity-60 grayscale'}>
              <QrCodeSvg value={ticket.qrPayload} size={260} />
            </div>

            <div className="text-center">
              <p className="font-price text-title-md tabular-nums">{ticket.ticketCode}</p>
              <p className="font-body text-body-sm text-secondary-text">
                {ticket.holderName} · {ticket.tierName}
                {ticket.seatLabel ? ` · Seat ${ticket.seatLabel}` : ''}
              </p>
              <p className="font-label text-label-sm text-caption-text mt-xs">
                {ticket.status === 'VALID'
                  ? 'Keep screen brightness high while scanning at the gate.'
                  : `Ticket status: ${ticket.status}`}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
