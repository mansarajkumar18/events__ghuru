export function StatusPill({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'success' | 'warning' | 'error' | 'purple' | 'neutral';
}) {
  const styles = {
    success: 'bg-success/15 text-main-text',
    warning: 'bg-warning/15 text-main-text',
    error: 'bg-error/15 text-error',
    purple: 'bg-purple-light text-electric-purple',
    neutral: 'bg-page-bg text-muted-text border border-border-line',
  };
  const dot = {
    success: 'bg-success',
    warning: 'bg-warning',
    error: 'bg-error',
    purple: 'bg-electric-purple',
    neutral: 'bg-muted-text',
  };

  return (
    <span
      className={`inline-flex items-center gap-micro px-xs py-micro rounded-full font-label text-label-sm uppercase whitespace-nowrap ${styles[tone]}`}
    >
      <span className={`w-2 h-2 rounded-full ${dot[tone]}`} aria-hidden="true" />
      {label}
    </span>
  );
}
