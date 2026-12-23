import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

export function ReservationTimerBanner({
  expiresAt,
  eventSlug,
  onExpired,
}: {
  expiresAt: number | null;
  eventSlug?: string;
  onExpired?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [notifiedExpiry, setNotifiedExpiry] = useState(false);

  useEffect(() => {
    setNotifiedExpiry(false);
  }, [expiresAt]);

  useEffect(() => {
    if (!expiresAt) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= expiresAt && !notifiedExpiry) {
        setNotifiedExpiry(true);
        onExpired?.();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt, notifiedExpiry]);

  if (!expiresAt) return null;
  const remainingSec = Math.max(0, Math.floor((expiresAt - now) / 1000));
  const mins = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const secs = String(remainingSec % 60).padStart(2, '0');
  const expired = remainingSec === 0;
  const urgent = !expired && remainingSec <= 120;

  if (expired) {
    return (
      <div
        role="alert"
        className="p-md rounded-lg bg-error/15 border border-error/40 text-main-text flex flex-wrap items-center justify-between gap-sm"
      >
        <div className="flex items-center gap-xs">
          <span className="material-symbols-outlined text-error" aria-hidden="true">
            timer_off
          </span>
          <div>
            <p className="font-label text-label-lg text-error">Reservation hold expired</p>
            <p className="font-body text-label-md text-muted-text">
              Your temporary ticket hold has ended so other attendees can book. Re-select passes to continue.
            </p>
          </div>
        </div>
        {eventSlug && (
          <Link
            to={`/events/${eventSlug}`}
            className="min-h-[40px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center"
          >
            Re-select Passes
          </Link>
        )}
      </div>
    );
  }

  return (
    <div
      className={`px-md py-sm rounded-lg border flex flex-wrap items-center justify-between gap-sm ${
        urgent
          ? 'bg-warning/15 border-warning text-main-text'
          : 'bg-purple-light/70 border-electric-purple/25 text-main-text'
      }`}
    >
      <div className="flex items-center gap-xs">
        <span
          className={`material-symbols-outlined text-[20px] ${
            urgent ? 'text-warning' : 'text-electric-purple'
          }`}
          aria-hidden="true"
        >
          schedule
        </span>
        <span className="font-body text-label-md">
          Your selection is reserved for{' '}
          <strong className="font-price text-label-lg tabular-nums">{mins}:{secs}</strong> while you complete checkout.
        </span>
      </div>
      <span className="font-label text-label-sm uppercase text-muted-text">10-min Hold Active</span>
    </div>
  );
}
