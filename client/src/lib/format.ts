export function formatInr(amount: number): string {
  if (amount === 0) return 'Free';
  return '₹' + Math.round(amount).toLocaleString('en-IN');
}

export function formatInrRaw(amount: number): string {
  const abs = Math.abs(Math.round(amount)).toLocaleString('en-IN');
  return amount < 0 ? `-₹${abs}` : `₹${abs}`;
}

/**
 * Canonical IST date format per Design System: "Sat, 09 Jan 2027"
 */
export function formatDateIst(iso?: string | Date | null): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Canonical IST date-time format per Design System: "Sat, 09 Jan 2027 • 6:00 PM IST"
 */
export function formatDateTimeIst(iso?: string | Date | null): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = formatDateIst(d);
  const timePart = d
    .toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
    .toUpperCase();
  return `${datePart} • ${timePart} IST`;
}

export function formatDateTime(iso?: string | Date | null): string {
  return formatDateTimeIst(iso);
}

export function formatTimeIst(iso?: string | Date | null): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '—';
  return (
    d.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }) + ' IST'
  );
}

export function formatCompactNumber(val: number): string {
  return Math.round(val).toLocaleString('en-IN');
}
