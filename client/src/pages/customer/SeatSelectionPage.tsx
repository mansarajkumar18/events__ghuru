import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCart } from '../../context/CartContext';
import type { EventDoc, SeatDoc } from '../../types';
import { formatInr } from '../../lib/format';
import { CardSkeleton } from '../../components/ui/StateViews';

export function SeatSelectionPage() {
  const { idOrSlug } = useParams();
  const navigate = useNavigate();
  const { setCart } = useCart();

  const [event, setEvent] = useState<EventDoc | null>(null);
  const [sessionId, setSessionId] = useState('');
  const [seats, setSeats] = useState<SeatDoc[]>([]);
  const [selectedSeats, setSelectedSeats] = useState<SeatDoc[]>([]);
  const [bookWithFriends, setBookWithFriends] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ event: EventDoc }>(`/events/${idOrSlug}`)
      .then((res) => {
        setEvent(res.event);
        const firstSess = res.event.sessions?.[0]?.sessionId || 'sess-1';
        setSessionId(firstSess);
      })
      .finally(() => setLoading(false));
  }, [idOrSlug]);

  useEffect(() => {
    if (!event || !sessionId) return;
    apiFetch<{ seats: SeatDoc[] }>(`/events/${event._id}/seats?sessionId=${encodeURIComponent(sessionId)}`)
      .then((res) => setSeats(res.seats))
      .catch(() => setSeats([]));
  }, [event?._id, sessionId]);

  const toggleSeat = (seat: SeatDoc) => {
    if (seat.status === 'BOOKED') return;
    setSelectedSeats((prev) =>
      prev.some((s) => s.seatId === seat.seatId)
        ? prev.filter((s) => s.seatId !== seat.seatId)
        : [...prev, seat]
    );
  };

  const handleContinue = async () => {
    if (!event) return;
    const sessObj = event.sessions.find((s) => s.sessionId === sessionId) || event.sessions[0];

    if (selectedSeats.length > 0) {
      await apiFetch(`/events/${event._id}/seats/hold`, {
        method: 'POST',
        body: JSON.stringify({
          sessionId,
          seatIds: selectedSeats.map((s) => s.seatId),
        }),
      }).catch(() => {});

      setCart((prev) => ({
        ...prev,
        event,
        sessionId,
        sessionLabel: sessObj?.label || event.dateDisplay,
        sessionDate: event.dateDisplay,
        seats: selectedSeats.map((s) => ({
          seatId: s.seatId,
          tierName: s.section,
          priceInr: s.priceInr,
        })),
        items: [],
        splitPayEnabled: bookWithFriends,
      }));
      navigate('/cart');
    } else {
      navigate(`/events/${event.slug}/tickets`);
    }
  };

  if (loading || !event) {
    return <div className="max-w-container-max mx-auto p-md"><CardSkeleton count={1} /></div>;
  }

  const isEnded = Boolean(event.isEnded || (event.startAt && new Date(event.startAt) <= new Date()));
  const isSoldOut = Boolean(event.isSoldOut || event.availabilityStatus === 'SOLD_OUT');
  if (isEnded || isSoldOut) {
    return (
      <div className="max-w-2xl mx-auto px-sm md:px-md py-2xl text-center bg-card-surface border border-border-line rounded-lg my-xl flex flex-col gap-md items-center">
        <span className="material-symbols-outlined text-[48px] text-muted-text" aria-hidden="true">
          {isEnded ? 'event_busy' : 'event_seat'}
        </span>
        <h1 className="font-headline text-headline-md text-main-text">
          {isEnded ? 'This event has ended' : 'All seats are sold out'}
        </h1>
        <p className="font-body text-body-md text-muted-text">
          {isEnded
            ? 'Seat selection is closed because this event has already started or ended.'
            : 'All passes for this show are currently sold out.'}
        </p>
        <button
          type="button"
          onClick={() => navigate(`/events/${event.slug}`)}
          className="min-h-[44px] px-lg rounded-md bg-deep-navy text-card-surface font-label text-label-md"
        >
          Back to Event Page
        </button>
      </div>
    );
  }

  const rows = [...new Set(seats.map((s) => s.row))];
  const subtotal = selectedSeats.reduce((sum, s) => sum + s.priceInr, 0);

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div>
        <span className="font-label text-label-sm uppercase text-electric-purple">
          Step 1 of 3 • {event.title}
        </span>
        <h1 className="font-headline text-headline-lg text-main-text">
          1. Choose Date &amp; Session
        </h1>
      </div>

      {/* Session Picker */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-sm">
        {event.sessions.map((sess) => (
          <button
            key={sess.sessionId}
            type="button"
            onClick={() => {
              setSessionId(sess.sessionId);
              setSelectedSeats([]);
            }}
            className={`text-left p-md rounded-lg border transition ${
              sessionId === sess.sessionId
                ? 'bg-deep-navy text-card-surface border-deep-navy shadow-md'
                : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple'
            }`}
          >
            <p className="font-label text-label-sm uppercase text-vibrant-orange">{sess.dateLabel}</p>
            <p className="font-title text-title-md mt-micro">{sess.timeLabel}</p>
            <p
              className={`font-body text-label-md mt-xs tabular-nums ${
                sessionId === sess.sessionId ? 'text-purple-light' : 'text-muted-text'
              }`}
            >
              {sess.seatsAvailable} seats available
            </p>
          </button>
        ))}
      </div>

      {/* Interactive Seat Map */}
      <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <div>
            <h2 className="font-headline text-headline-md text-main-text">2. Pick Your Seats</h2>
            <p className="font-body text-body-md text-muted-text">
              Tap seats to reserve for 10 minutes while you complete checkout.
            </p>
          </div>
          <label className="inline-flex items-center gap-xs px-sm py-xs rounded-full bg-purple-light text-electric-purple font-label text-label-md cursor-pointer">
            <input
              type="checkbox"
              checked={bookWithFriends}
              onChange={(e) => setBookWithFriends(e.target.checked)}
              className="rounded text-electric-purple"
            />
            Book with friends (Split Pay)
          </label>
        </div>

        {/* Stage Indicator */}
        <div className="w-full max-w-xl mx-auto py-xs rounded-full bg-deep-navy text-card-surface text-center font-label text-label-sm uppercase tracking-widest">
          STAGE / PERFORMANCE DECK
        </div>

        {seats.length === 0 ? (
          <div className="text-center py-lg">
            <p className="font-body text-body-md text-muted-text">
              This session uses open/tier admission without numbered seating.
            </p>
            <button
              type="button"
              onClick={() => navigate(`/events/${event.slug}/tickets`)}
              className="mt-sm min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg"
            >
              Choose Ticket Tiers
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-sm items-center overflow-x-auto py-sm">
            {rows.map((r) => {
              const rowSeats = seats.filter((s) => s.row === r);
              return (
                <div key={r} className="flex items-center gap-xs">
                  <span className="w-8 font-label text-label-md text-muted-text text-right mr-xs">
                    {r}
                  </span>
                  {rowSeats.map((s) => {
                    const isSelected = selectedSeats.some((sel) => sel.seatId === s.seatId);
                    const isBooked = s.status === 'BOOKED';
                    return (
                      <button
                        key={s.seatId}
                        type="button"
                        disabled={isBooked}
                        onClick={() => toggleSeat(s)}
                        title={`${s.seatId} • ${s.section} • ${formatInr(s.priceInr)}`}
                        className={`w-10 h-10 rounded-sm font-label text-label-sm tabular-nums transition ${
                          isBooked
                            ? 'bg-border-line text-muted-text cursor-not-allowed line-through'
                            : isSelected
                              ? 'bg-electric-purple text-card-surface ring-2 ring-electric-purple/40 scale-105'
                              : 'bg-page-bg border border-border-line text-main-text hover:border-electric-purple'
                        }`}
                      >
                        {s.seatId}
                      </button>
                    );
                  })}
                  <span className="ml-sm font-label text-label-sm text-muted-text hidden sm:inline tabular-nums">
                    {rowSeats[0]?.section} ({formatInr(rowSeats[0]?.priceInr || 0)})
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Legend */}
        <div className="flex flex-wrap items-center justify-center gap-md pt-sm border-t border-border-line">
          <span className="inline-flex items-center gap-xs font-label text-label-sm">
            <span className="w-4 h-4 rounded-sm bg-page-bg border border-border-line" /> Available
          </span>
          <span className="inline-flex items-center gap-xs font-label text-label-sm">
            <span className="w-4 h-4 rounded-sm bg-electric-purple" /> Selected
          </span>
          <span className="inline-flex items-center gap-xs font-label text-label-sm">
            <span className="w-4 h-4 rounded-sm bg-border-line" /> Booked
          </span>
        </div>
      </section>

      {/* Bottom Sticky Summary Bar */}
      <div className="bg-deep-navy text-card-surface rounded-lg p-md flex flex-wrap items-center justify-between gap-sm sticky bottom-4 z-30 shadow-xl">
        <div>
          <p className="font-label text-label-sm uppercase text-purple-light">
            Selected Seats ({selectedSeats.length})
          </p>
          <p className="font-title text-title-md tabular-nums">
            {selectedSeats.length > 0
              ? `${selectedSeats.map((s) => s.seatId).join(', ')} • ${formatInr(subtotal)}`
              : 'No seats picked yet — or choose standing passes'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleContinue}
          className="min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95"
        >
          {selectedSeats.length > 0 ? 'Continue to Cart' : 'Choose Ticket Tiers'}
        </button>
      </div>
    </div>
  );
}
