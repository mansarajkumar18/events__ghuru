export function formatInr(amount: number): string {
  if (amount === 0) return 'Free';
  return '₹' + Math.round(amount).toLocaleString('en-IN');
}

export function formatInrRaw(amount: number): string {
  const abs = Math.abs(Math.round(amount)).toLocaleString('en-IN');
  return amount < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function formatDateTime(iso?: string | Date | null): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeIst(iso?: string | Date | null): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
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
