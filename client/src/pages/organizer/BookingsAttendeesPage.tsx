import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { StatusPill } from '../../components/ui/StatusPill';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import type { BookingRecord, EventDoc } from '../../types';

function csvCell(val: string | number) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function maskEmail(email: string) {
  const [user, dom] = email.split('@');
  if (!dom) return '***';
  return `${user.slice(0, 2)}***@${dom}`;
}

export function BookingsAttendeesPage() {
  const [params] = useSearchParams();
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [events, setEvents] = useState<Array<{ _id: string; title: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [query, setQuery] = useState(params.get('q') || '');
  const [eventFilter, setEventFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [maskContacts, setMaskContacts] = useState(true);

  const [broadcastEventId, setBroadcastEventId] = useState('');
  const [title, setTitle] = useState('Gate Opening & Transit Advisory');
  const [message, setMessage] = useState('Gates open 60 mins prior to showtime. Keep your QR ticket ready.');
  const [sentInfo, setSentInfo] = useState('');
  const [sending, setSending] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ bookings: BookingRecord[]; events: EventDoc[] }>(
        '/organizer/attendees'
      );
      setBookings(res.bookings);
      setEvents(res.events);
      if (!broadcastEventId && res.events[0]) setBroadcastEventId(res.events[0]._id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendees');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    const qParam = params.get('q');
    if (qParam !== null) setQuery(qParam);
  }, [params]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookings.filter((b) => {
      if (eventFilter !== 'ALL' && b.eventMongoId !== eventFilter) return false;
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (q) {
        const hay = `${b.bookingCode} ${b.attendeeName} ${b.attendeeEmail} ${b.eventTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bookings, eventFilter, statusFilter, query]);

  const exportCsv = () => {
    const headers = ['Booking Code', 'Attendee Name', 'Email', 'Event', 'Tickets', 'Subtotal INR', 'Status'];
    const rows = filtered.map((b) => [
      csvCell(b.bookingCode),
      csvCell(b.attendeeName),
      csvCell(maskContacts ? maskEmail(b.attendeeEmail) : b.attendeeEmail),
      csvCell(b.eventTitle),
      csvCell(b.tickets.length),
      csvCell(b.subtotalInr ?? b.totalInr),
      csvCell(b.status),
    ]);
    const csv = [headers.map(csvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `event-ghuru-attendees-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setSentInfo('');
    setError('');
    try {
      const res = await apiFetch<{ sentCount: number }>('/organizer/broadcast', {
        method: 'POST',
        body: JSON.stringify({ eventId: broadcastEventId || undefined, title, message }),
      });
      setSentInfo(`In-app notification delivered to ${res.sentCount} confirmed attendee account(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Broadcast failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Bookings &amp; Attendees ({filtered.length})
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Filter ticket holders, export privacy-safe CSV rosters &amp; send in-app gate alerts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-xs">
          <label className="inline-flex items-center gap-micro font-label text-label-sm text-main-text bg-card-surface border border-border-line rounded-md px-sm min-h-[40px] cursor-pointer">
            <input
              type="checkbox"
              checked={maskContacts}
              onChange={(e) => setMaskContacts(e.target.checked)}
            />
            Mask emails in export
          </label>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={exportCsv}
            className="min-h-[40px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center gap-xs disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              download
            </span>
            Export CSV
          </button>
        </div>
      </div>

      {error && <ErrorRetry message={error} onRetry={load} />}

      {/* In-App Broadcast Composer (honest channel label) */}
      <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
        <div>
          <h2 className="font-headline text-title-md text-main-text">
            In-App Attendee Notification Broadcast
          </h2>
          <p className="font-body text-label-sm text-muted-text">
            Sends an instant alert to confirmed ticket holders inside Event Ghuru Notifications.
          </p>
        </div>
        {sentInfo && (
          <p role="status" className="font-label text-label-md text-success">
            {sentInfo}
          </p>
        )}
        <form onSubmit={sendBroadcast} className="grid grid-cols-1 md:grid-cols-12 gap-sm">
          <select
            value={broadcastEventId}
            onChange={(e) => setBroadcastEventId(e.target.value)}
            aria-label="Target event"
            className="md:col-span-3 h-[44px] px-sm rounded-md border border-border-line"
          >
            {events.map((ev) => (
              <option key={ev._id} value={ev._id}>
                {ev.title}
              </option>
            ))}
          </select>
          <input
            required
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Notification title"
            className="md:col-span-3 h-[44px] px-sm rounded-md border border-border-line"
          />
          <input
            required
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Short message for ticket holders"
            className="md:col-span-4 h-[44px] px-sm rounded-md border border-border-line"
          />
          <button
            type="submit"
            disabled={sending || events.length === 0}
            className="md:col-span-2 min-h-[44px] rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:brightness-110 transition disabled:opacity-50"
          >
            {sending ? 'Sending...' : 'Send Alert'}
          </button>
        </form>
      </section>

      {/* Search & Filter Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-sm">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search code, attendee, email, event..."
          className="h-[44px] px-sm rounded-md border border-border-line bg-card-surface"
        />
        <select
          value={eventFilter}
          onChange={(e) => setEventFilter(e.target.value)}
          aria-label="Filter by event"
          className="h-[44px] px-sm rounded-md border border-border-line bg-card-surface"
        >
          <option value="ALL">All events</option>
          {events.map((ev) => (
            <option key={ev._id} value={ev._id}>
              {ev.title}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by booking status"
          className="h-[44px] px-sm rounded-md border border-border-line bg-card-surface"
        >
          <option value="ALL">All statuses</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="REFUNDED">Refunded</option>
          <option value="PENDING">Pending</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      {loading ? (
        <CardSkeleton count={2} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="group"
          title="No matching attendees found"
          message="Confirmed ticket holders appear here as soon as bookings are completed."
          ctaLabel="Create Event"
          ctaTo="/organizer/create-event"
        />
      ) : (
        <section className="bg-card-surface border border-border-line rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-border-line bg-page-bg font-label text-label-sm uppercase text-muted-text">
                <th className="p-md">Booking</th>
                <th className="p-md">Attendee</th>
                <th className="p-md">Event</th>
                <th className="p-md">Passes</th>
                <th className="p-md">Ticket Sales</th>
                <th className="p-md">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((b) => (
                <tr key={b.id} className="border-b border-border-line last:border-b-0">
                  <td className="p-md font-label text-label-md text-electric-purple tabular-nums">
                    {b.bookingCode}
                  </td>
                  <td className="p-md">
                    <p className="font-label text-label-lg text-main-text">{b.attendeeName}</p>
                    <p className="font-body text-label-sm text-muted-text">
                      {maskContacts ? maskEmail(b.attendeeEmail) : b.attendeeEmail}
                    </p>
                  </td>
                  <td className="p-md font-body text-body-md text-main-text">{b.eventTitle}</td>
                  <td className="p-md font-label text-label-md tabular-nums">
                    {b.tickets.length} ({b.tickets.map((t) => t.seatLabel || t.tierName).join(', ')})
                  </td>
                  <td className="p-md font-price text-price-md tabular-nums">
                    {formatInrRaw(b.subtotalInr ?? b.totalInr)}
                  </td>
                  <td className="p-md">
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </OrganizerLayout>
  );
}
