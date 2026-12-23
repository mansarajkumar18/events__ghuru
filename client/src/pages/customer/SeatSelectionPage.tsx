import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCart } from '../../context/CartContext';
import type { EventDoc, SeatDoc } from '../../types';
import { formatInr } from '../../lib/format';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';
import { ReservationTimerBanner } from '../../components/ui/ReservationTimerBanner';

export function SeatSelectionPage() {
  const { idOrSlug } = useParams();
  const navigate = useNavigate();
  const { cart, setCart, ensureHoldToken } = useCart();

  const [event, setEvent] = useState<EventDoc | null>(null);
  const [sessionId, setSessionId] = useState('');
  const [seats, setSeats] = useState<SeatDoc[]>([]);
  const [selectedSeats, setSelectedSeats] = useState<SeatDoc[]>([]);
  const [holdError, setHoldError] = useState('');
  const [holding, setHolding] = useState(false);
  const [seatsLoading, setSeatsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ event: EventDoc }>(`/events/${idOrSlug}`);
      setEvent(res.event);
      const firstSess = res.event.sessions?.[0]?.sessionId || 'sess-1';
      setSessionId(firstSess);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load event');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [idOrSlug]);

  const loadSeats = () => {
    if (!event || !sessionId) return;
    setSeatsLoading(true);
    apiFetch<{ seats: SeatDoc[] }>(`/events/${event._id}/seats?sessionId=${encodeURIComponent(sessionId)}`)
      .then((res) => setSeats(res.seats))
      .catch(() => setSeats([]))
      .finally(() => setSeatsLoading(false));
  };

  useEffect(() => {
    loadSeats();
  }, [event?._id, sessionId]);

  if (loading) {
    return (
      <div className="max-w-container-max mx-auto p-md">
        <CardSkeleton count={1} />
      </div>
    );
  }
  if (error || !event) {
    return (
      <div className="max-w-container-max mx-auto p-md">
        <ErrorRetry message={error || 'Event not found'} onRetry={load} />
      </div>
    );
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

  const sessObj = event.sessions.find((s) => s.sessionId === sessionId) || event.sessions[0];
  const holdToken = ensureHoldToken();

  const toggleSeat = (seat: SeatDoc) => {
    setHoldError('');
    if (seat.status === 'BOOKED') return;
    if (seat.status === 'HELD' && !selectedSeats.some((s) => s.seatId === seat.seatId)) {
      // Allow server hold check on Continue if someone else holds it
    }
    setSelectedSeats((prev) =>
      prev.some((s) => s.seatId === seat.seatId)
        ? prev.filter((s) => s.seatId !== seat.seatId)
        : [...prev, seat]
    );
  };

  const handleContinue = async () => {
    setHoldError('');
    if (selectedSeats.length === 0) {
      navigate(`/events/${event.slug}/tickets?sessionId=${encodeURIComponent(sessionId)}`);
      return;
    }

    setHolding(true);
    try {
      const holdRes = await apiFetch<{ heldCount: number; heldUntil: string; holdToken: string }>(
        `/events/${event._id}/seats/hold`,
        {
          method: 'POST',
          body: JSON.stringify({
            sessionId,
            seatIds: selectedSeats.map((s) => s.seatId),
            holdToken,
          }),
        }
      );

      const newIdempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;

      setCart((prev) => ({
        ...prev,
        event,
        sessionId,
        sessionLabel: sessObj?.label || event.dateDisplay,
        sessionDate: event.dateDisplay,
        holdToken: holdRes.holdToken || holdToken,
        holdExpiresAt: new Date(holdRes.heldUntil).getTime(),
        idempotencyKey: newIdempotencyKey,
        pendingBookingCode: null,
        seats: selectedSeats.map((s) => ({
          seatId: s.seatId,
          tierName: s.section,
          priceInr: s.priceInr,
        })),
        items: [],
      }));
      navigate('/cart');
    } catch (err) {
      setHoldError(
        err instanceof Error
          ? err.message
          : 'Selected seats could not be held — please choose available seats.'
      );
      loadSeats();
    } finally {
      setHolding(false);
    }
  };

  const rows = [...new Set(seats.map((s) => s.row))].sort();
  const subtotal = selectedSeats.reduce((sum, s) => sum + s.priceInr, 0);
  const feePct = event.convenienceFeePercent ?? 6.5;
  const gstPct = event.gstPercent ?? 18.0;
  const estFee = subtotal > 0 ? Math.round((subtotal * feePct) / 100) : 0;
  const estGst = estFee > 0 ? Math.round((estFee * gstPct) / 100) : 0;
  const estAllIn = subtotal + estFee + estGst;
  const mapAvailableCount = seats.filter((s) => s.status === 'AVAILABLE').length;
  const hasActiveSeatMap = Boolean(sessObj?.hasSeatMap && seats.length > 0);

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      {cart.event?._id === event._id && cart.holdExpiresAt && (
        <ReservationTimerBanner
          expiresAt={cart.holdExpiresAt}
          eventSlug={event.slug}
          onExpired={() => {
            setSelectedSeats([]);
            loadSeats();
          }}
        />
      )}

      <div>
        <span className="font-label text-label-sm uppercase text-electric-purple">
          Step 1 of 3 • {event.title}
        </span>
        <h1 className="font-headline text-headline-lg text-main-text">
          {hasActiveSeatMap ? 'Choose Date & Pick Your Seats' : 'Choose Date & Select Tickets'}
        </h1>
      </div>

      {/* Session Picker */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-sm">
        {event.sessions.map((sess) => {
          const isCurrent = sessionId === sess.sessionId;
          return (
            <button
              key={sess.sessionId}
              type="button"
              onClick={() => {
                setSessionId(sess.sessionId);
                setSelectedSeats([]);
                setHoldError('');
              }}
              className={`text-left p-md rounded-lg border transition ${
                isCurrent
                  ? 'bg-deep-navy text-card-surface border-deep-navy shadow-md'
                  : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple'
              }`}
            >
              <p className="font-label text-label-sm uppercase text-electric-purple">{sess.dateLabel}</p>
              <p className="font-title text-title-md mt-micro">{sess.timeLabel}</p>
              <p
                className={`font-body text-label-md mt-xs tabular-nums ${
                  isCurrent ? 'text-purple-light' : 'text-muted-text'
                }`}
              >
                {isCurrent && seats.length > 0
                  ? `${mapAvailableCount} seat${mapAvailableCount === 1 ? '' : 's'} available on map`
                  : `${event.remainingCapacity ?? sess.seatsAvailable} total passes left`}
              </p>
            </button>
          );
        })}
      </div>

      {holdError && (
        <div role="alert" className="p-md rounded-md bg-error/15 border border-error/30 text-error font-label text-label-md">
          {holdError}
        </div>
      )}

      {/* Interactive Seat Map or Honest Tier Admission Redirect */}
      <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
        {seatsLoading ? (
          <div className="py-xl flex items-center justify-center gap-sm text-muted-text font-label text-label-md">
            <span className="w-4 h-4 rounded-full bg-electric-purple animate-pulse" aria-hidden="true" />
            Loading live seat availability...
          </div>
        ) : hasActiveSeatMap ? (
          <>
            <div>
              <h2 className="font-headline text-headline-md text-main-text">2. Pick Your Seats</h2>
              <p className="font-body text-body-md text-muted-text">
                Select numbered seats below to lock a 10-minute reservation hold while you complete checkout.
              </p>
            </div>

            <div className="w-full max-w-xl mx-auto py-xs rounded-full bg-deep-navy text-card-surface text-center font-label text-label-sm uppercase tracking-widest">
              STAGE / PERFORMANCE DECK
            </div>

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
                      const isHeldOther = s.status === 'HELD' && !isSelected;
                      return (
                        <button
                          key={s.seatId}
                          type="button"
                          disabled={isBooked || isHeldOther}
                          onClick={() => toggleSeat(s)}
                          title={`${s.seatId} • ${s.section} • ${formatInr(s.priceInr)}${
                            isBooked ? ' (Booked)' : isHeldOther ? ' (Temporarily Held)' : ''
                          }`}
                          className={`w-10 h-10 rounded-sm font-label text-label-sm tabular-nums transition ${
                            isBooked || isHeldOther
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

            <div className="flex flex-wrap items-center justify-center gap-md pt-sm border-t border-border-line">
              <span className="inline-flex items-center gap-xs font-label text-label-sm">
                <span className="w-4 h-4 rounded-sm bg-page-bg border border-border-line" /> Available
              </span>
              <span className="inline-flex items-center gap-xs font-label text-label-sm">
                <span className="w-4 h-4 rounded-sm bg-electric-purple" /> Selected
              </span>
              <span className="inline-flex items-center gap-xs font-label text-label-sm">
                <span className="w-4 h-4 rounded-sm bg-border-line" /> Booked / Held
              </span>
            </div>
          </>
        ) : (
          <div className="text-center py-lg flex flex-col items-center gap-sm">
            <h2 className="font-headline text-headline-md text-main-text">Select Tickets</h2>
            <p className="font-body text-body-md text-muted-text max-w-md">
              This session uses open zone / tier passes rather than numbered seat selection.
            </p>
            <button
              type="button"
              onClick={() =>
                navigate(`/events/${event.slug}/tickets?sessionId=${encodeURIComponent(sessionId)}`)
              }
              className="mt-xs min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95"
            >
              Select Tickets
            </button>
          </div>
        )}
      </section>

      {/* Bottom Sticky Summary Bar — clears CustomerLayout 57px mobile bottom nav */}
      {hasActiveSeatMap && (
        <div className="bg-deep-navy text-card-surface rounded-lg p-md flex flex-wrap items-center justify-between gap-sm sticky bottom-[68px] lg:bottom-4 z-30 shadow-xl">
          <div>
            <p className="font-label text-label-sm uppercase text-purple-light">
              Selected Seats ({selectedSeats.length})
            </p>
            <p className="font-title text-title-md tabular-nums">
              {selectedSeats.length > 0
                ? `${selectedSeats.map((s) => s.seatId).join(', ')} • ${formatInr(estAllIn)} all-in (${formatInr(subtotal)} + fees & GST)`
                : 'No seats picked yet — or select general passes'}
            </p>
          </div>
          <button
            type="button"
            disabled={holding}
            onClick={handleContinue}
            className="min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95 disabled:opacity-60"
          >
            {holding
              ? 'Reserving Seats...'
              : selectedSeats.length > 0
                ? 'Hold Seats & Continue'
                : 'Select Tickets'}
          </button>
        </div>
      )}
    </div>
  );
}
