import type { BookingRecord, EventDoc } from '../types';

function formatIcsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function downloadEventIcs(booking: BookingRecord, event?: EventDoc | null) {
  const start = event?.startAt ? new Date(event.startAt) : new Date(Date.now() + 86400000);
  const end = new Date(start.getTime() + 3 * 60 * 60 * 1000);
  const escapeIcs = (str: string) =>
    String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Event Ghuru//Ticketing//EN',
    'BEGIN:VEVENT',
    `UID:${booking.bookingCode}@eventghuru.in`,
    `DTSTAMP:${formatIcsDate(new Date())}`,
    `DTSTART:${formatIcsDate(start)}`,
    `DTEND:${formatIcsDate(end)}`,
    `SUMMARY:${escapeIcs(booking.eventTitle)}`,
    `LOCATION:${escapeIcs(`${booking.venueName}, ${booking.city}`)}`,
    `DESCRIPTION:${escapeIcs(
      `Booking ID: ${booking.bookingCode} | Passes: ${booking.tickets
        .map((t) => t.seatLabel || t.tierName)
        .join(', ')}`
    )}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([lines], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${booking.bookingCode}-event.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
