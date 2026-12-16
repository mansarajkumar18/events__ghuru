import { Link } from 'react-router-dom';

export function CardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-card-surface border border-border-line rounded-lg overflow-hidden animate-pulse"
        >
          <div className="aspect-[16/10] bg-border-line" />
          <div className="p-md flex flex-col gap-sm">
            <div className="h-4 w-24 bg-border-line rounded-full" />
            <div className="h-6 w-4/5 bg-border-line rounded" />
            <div className="h-4 w-2/3 bg-border-line rounded" />
            <div className="h-10 w-full bg-border-line rounded-md mt-xs" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon = 'event_busy',
  title,
  message,
  ctaLabel = 'Explore Events',
  ctaTo = '/explore',
  onAction,
}: {
  icon?: string;
  title: string;
  message: string;
  ctaLabel?: string;
  ctaTo?: string;
  onAction?: () => void;
}) {
  return (
    <div className="bg-card-surface border border-border-line rounded-lg p-xl text-center flex flex-col items-center gap-sm max-w-lg mx-auto">
      <span className="w-14 h-14 rounded-full bg-purple-light text-electric-purple inline-flex items-center justify-center">
        <span className="material-symbols-outlined text-[28px]">{icon}</span>
      </span>
      <h3 className="font-headline text-headline-md text-main-text">{title}</h3>
      <p className="font-body text-body-md text-muted-text">{message}</p>
      {onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="min-h-[48px] px-lg rounded-md bg-deep-navy text-card-surface font-label text-label-lg hover:bg-navy-surface transition"
        >
          {ctaLabel}
        </button>
      ) : (
        <Link
          to={ctaTo}
          className="min-h-[48px] px-lg rounded-md bg-deep-navy text-card-surface font-label text-label-lg inline-flex items-center hover:bg-navy-surface transition"
        >
          {ctaLabel}
        </Link>
      )}
    </div>
  );
}

export function ErrorRetry({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="bg-card-surface border border-error/30 rounded-lg p-lg flex flex-col sm:flex-row items-center justify-between gap-sm">
      <div className="flex items-center gap-sm">
        <span className="w-10 h-10 rounded-full bg-error/15 text-error inline-flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined text-[22px]">error</span>
        </span>
        <div>
          <p className="font-label text-label-lg text-main-text">Could not load data</p>
          <p className="font-body text-body-md text-muted-text">{message}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-lg shrink-0"
      >
        Retry
      </button>
    </div>
  );
}
