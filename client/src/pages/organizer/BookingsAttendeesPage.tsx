import { useEffect, useState } from 'react';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { formatInrRaw } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';
import type { BookingRecord, EventDoc } from '../../types';

export function BookingsAttendeesPage() {
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [events, setEvents] = useState<Array<{ _id: string; title: string }>>([]);
  const [broadcastEventId, setBroadcastEventId] = useState('');
  const [title, setTitle] = useState('Gate Opening & Transit Advisory');
  const [message, setMessage] = useState('Gates open at 5:00 PM IST. Keep your offline QR ticket ready.');
  const [sentInfo, setSentInfo] = useState('');

  useEffect(() => {
    apiFetch<{ bookings: BookingRecord[]; events: EventDoc[] }>('/organizer/attendees')
      .then((res) => {
        setBookings(res.bookings);
        setEvents(res.events);
        if (res.events[0]) setBroadcastEventId(res.events[0]._id);
      })
      .catch(() => {});
  }, []);

  const sendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ sentCount: number }>('/organizer/broadcast', {
      method: 'POST',
      body: JSON.stringify({ eventId: broadcastEventId, title, message }),
    });
    setSentInfo(`Broadcast delivered to ${res.sentCount} registered attendee account(s)!`);
  };

  return (
    <OrganizerLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">
          Bookings &amp; Attendees ({bookings.length})
        </h1>
        <p className="font-body text-body-md text-muted-text">
          View confirmed ticket holders &amp; send gate updates via Notification Broadcast.
        </p>
      </div>

      <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
        <h2 className="font-headline text-title-md text-main-text">
          WhatsApp &amp; Email Broadcast Composer
        </h2>
        {sentInfo && <p className="font-label text-label-md text-success">{sentInfo}</p>}
        <form onSubmit={sendBroadcast} className="grid grid-cols-1 md:grid-cols-12 gap-sm">
          <select
            value={broadcastEventId}
            onChange={(e) => setBroadcastEventId(e.target.value)}
            className="md:col-span-3 h-[48px] px-sm rounded-md border border-border-line"
          >
            {events.map((ev) => <option key={ev._id} value={ev._id}>{ev.title}</option>)}
          </select>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="md:col-span-3 h-[48px] px-sm rounded-md border border-border-line"
          />
          <input
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="md:col-span-4 h-[48px] px-sm rounded-md border border-border-line"
          />
          <button
            type="submit"
            className="md:col-span-2 min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:brightness-110 transition"
          >
            Send Update
          </button>
        </form>
      </section>

      <section className="bg-card-surface border border-border-line rounded-lg overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-border-line bg-page-bg font-label text-label-sm uppercase text-muted-text">
              <th className="p-md">Booking</th>
              <th className="p-md">Attendee</th>
              <th className="p-md">Event</th>
              <th className="p-md">Passes</th>
              <th className="p-md">Amount</th>
              <th className="p-md">Status</th>
            </tr>
          </thead>
          <tbody>
            {bookings.map((b) => (
              <tr key={b.id} className="border-b border-border-line last:border-b-0">
                <td className="p-md font-label text-label-md text-electric-purple tabular-nums">
                  {b.bookingCode}
                </td>
                <td className="p-md">
                  <p className="font-label text-label-lg text-main-text">{b.attendeeName}</p>
                  <p className="font-body text-label-sm text-muted-text">{b.attendeeEmail}</p>
                </td>
                <td className="p-md font-body text-body-md text-main-text">{b.eventTitle}</td>
                <td className="p-md font-label text-label-md tabular-nums">
                  {b.tickets.length} ({b.tickets.map((t) => t.seatLabel || t.tierName).join(', ')})
                </td>
                <td className="p-md font-price text-price-md tabular-nums">{formatInrRaw(b.totalInr)}</td>
                <td className="p-md">
                  <StatusPill
                    label={b.status}
                    tone={b.status === 'CONFIRMED' ? 'success' : 'warning'}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </OrganizerLayout>
  );
}
