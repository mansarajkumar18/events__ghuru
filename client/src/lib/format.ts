export function formatInr(amount: number): string {
  if (amount === 0) return 'Free';
  return '₹' + Math.round(amount).toLocaleString('en-IN');
}

export function formatInrRaw(amount: number): string {
  return '₹' + Math.round(amount).toLocaleString('en-IN');
}

export function formatDateTime(iso?: string | Date | null): string {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
