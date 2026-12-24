export type StatusTone = 'success' | 'warning' | 'error' | 'purple' | 'info' | 'neutral';

export function StatusPill({
  label,
  tone = 'neutral',
  surface = 'light',
}: {
  label: string;
  tone?: StatusTone;
  surface?: 'light' | 'dark';
}) {
  const lightStyles: Record<StatusTone, string> = {
    success: 'bg-success/15 text-main-text',
    warning: 'bg-warning/15 text-main-text',
    error: 'bg-error/15 text-error',
    purple: 'bg-purple-light text-purple-deep',
    info: 'bg-info/15 text-main-text',
    neutral: 'bg-page-bg text-secondary-text border border-border-line',
  };
  const darkStyles: Record<StatusTone, string> = {
    success: 'bg-success/20 text-card-surface border border-success/40',
    warning: 'bg-warning/20 text-card-surface border border-warning/40',
    error: 'bg-error/20 text-card-surface border border-error/40',
    purple: 'bg-electric-purple/25 text-card-surface border border-purple-light/30',
    info: 'bg-info/20 text-card-surface border border-info/40',
    neutral: 'bg-navy-surface text-purple-light border border-card-surface/20',
  };
  const styles = surface === 'dark' ? darkStyles : lightStyles;
  const dot: Record<StatusTone, string> = {
    success: 'bg-success',
    warning: 'bg-warning',
    error: 'bg-error',
    purple: 'bg-electric-purple',
    info: 'bg-info',
    neutral: 'bg-secondary-text',
  };

  return (
    <span
      className={`inline-flex items-center gap-micro px-xs py-micro rounded-full font-label text-label-sm uppercase whitespace-nowrap ${styles[tone]}`}
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${dot[tone]}`} aria-hidden="true" />
      {label}
    </span>
  );
}
