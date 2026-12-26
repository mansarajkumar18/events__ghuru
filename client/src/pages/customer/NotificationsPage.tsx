import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/format';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';

interface NotificationDoc {
  _id: string;
  type: string;
  title: string;
  message: string;
  actionLabel: string;
  link: string;
  read: boolean;
  createdAt: string;
}

function getNotificationIcon(type: string): string {
  const t = (type || '').toUpperCase();
  if (t.includes('REFUND')) return 'currency_rupee';
  if (t.includes('PAYMENT')) return 'payments';
  if (t.includes('BOOKING') || t.includes('TICKET')) return 'confirmation_number';
  if (t.includes('EVENT') || t.includes('REMINDER')) return 'event';
  if (t.includes('GROUP')) return 'groups';
  if (t.includes('ACCOUNT') || t.includes('SECURITY')) return 'shield';
  return 'notifications';
}

function getSafeInternalLink(link?: string): string {
  if (!link || !link.startsWith('/') || link.startsWith('//')) return '/';
  return link;
}

export function NotificationsPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<NotificationDoc[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ notifications: NotificationDoc[] }>('/users/notifications');
      setItems(res.notifications);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [user?.id]);

  const markRead = async (id: string) => {
    setError('');
    try {
      await apiFetch(`/users/notifications/${id}/read`, { method: 'PATCH' });
      setItems((prev) => prev.map((n) => (n._id === id ? { ...n, read: true } : n)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark notification as read.');
    }
  };

  const markAllRead = async () => {
    setError('');
    setFeedback('');
    try {
      await apiFetch('/users/notifications/read-all', { method: 'PATCH' });
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
      setFeedback('All notifications marked as read.');
      window.setTimeout(() => setFeedback(''), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark all notifications as read.');
    }
  };

  if (!user) {
    return (
      <div className="max-w-container-max mx-auto px-sm md:px-md py-2xl">
        <EmptyState
          icon="notifications"
          title="Sign in for live alerts"
          message="Receive booking confirmations, refund updates, and account alerts."
          ctaLabel="Login"
          ctaTo="/login?returnTo=/notifications"
        />
      </div>
    );
  }

  const unreadCount = items.filter((i) => !i.read).length;
  const visibleItems = filter === 'unread' ? items.filter((i) => !i.read) : items;

  return (
    <div className="eg-page-enter">
      {/* Midnight Header Banner (Phase 1–10 Consistency) */}
      <section className="relative overflow-hidden bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-0 h-64 w-64 rounded-full bg-electric-purple/20 blur-3xl"
        />
        <div className="relative max-w-3xl mx-auto px-sm md:px-md py-lg lg:py-xl flex flex-wrap items-end justify-between gap-sm">
          <div>
            <span className="px-sm py-micro rounded-full bg-card-surface/10 border border-card-surface/15 text-purple-light font-label text-label-sm uppercase inline-block">
              Activity &amp; Alerts
            </span>
            <h1 className="font-headline text-display-lg-mobile md:text-headline-lg text-card-surface mt-xs">
              Notifications
            </h1>
            <p className="font-body text-body-md text-purple-light mt-micro">
              Booking confirmations, refund updates, reminders, and account alerts.
            </p>
          </div>
          {!loading && unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllRead}
              className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:bg-purple-deep active:scale-[0.98] transition-all duration-150 motion-reduce:transition-none"
            >
              Mark all as read ({unreadCount})
            </button>
          )}
        </div>
      </section>

      <div className="max-w-3xl mx-auto px-sm md:px-md py-xl flex flex-col gap-md">
        {/* All / Unread Filter Pills */}
        {!loading && items.length > 0 && (
          <div className="flex flex-wrap items-center gap-xs" role="tablist" aria-label="Filter notifications">
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              onClick={() => setFilter('all')}
              className={`min-h-[44px] px-md rounded-full font-label text-label-sm border transition-colors ${
                filter === 'all'
                  ? 'bg-deep-navy text-card-surface border-deep-navy'
                  : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple'
              }`}
            >
              All ({items.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'unread'}
              onClick={() => setFilter('unread')}
              className={`min-h-[44px] px-md rounded-full font-label text-label-sm border transition-colors ${
                filter === 'unread'
                  ? 'bg-deep-navy text-card-surface border-deep-navy'
                  : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>
        )}

        {feedback && (
          <div role="status" className="p-sm rounded-md bg-success/10 border border-success/25 text-main-text font-label text-label-md">
            {feedback}
          </div>
        )}

        {error && <ErrorRetry message={error} onRetry={load} />}

        {loading ? (
          <CardSkeleton count={2} />
        ) : items.length === 0 ? (
          <EmptyState
            icon="notifications_none"
            title="All caught up"
            message="Booking confirmations, refund updates, and alerts will appear here."
            ctaLabel="Explore Events"
            ctaTo="/explore"
          />
        ) : visibleItems.length === 0 ? (
          <EmptyState
            icon="done_all"
            title="No unread notifications"
            message="You have read all your recent updates."
            ctaLabel="View All Notifications"
            onAction={() => setFilter('all')}
          />
        ) : (
          <div className="flex flex-col gap-sm">
            {visibleItems.map((n) => (
              <article
                key={n._id}
                className={`bg-card-surface border rounded-lg p-md flex flex-col sm:flex-row sm:items-center justify-between gap-sm shadow-sm transition-colors ${
                  n.read ? 'border-border-line' : 'border-electric-purple bg-purple-light/20'
                }`}
              >
                <div className="flex items-start gap-sm min-w-0">
                  <span
                    className={`w-10 h-10 rounded-full shrink-0 inline-flex items-center justify-center ${
                      n.read ? 'bg-page-bg text-secondary-text' : 'bg-electric-purple/15 text-electric-purple'
                    }`}
                    aria-hidden="true"
                  >
                    <span className="material-symbols-outlined text-[20px]">
                      {getNotificationIcon(n.type)}
                    </span>
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-xs">
                      {!n.read && (
                        <span
                          className="w-2 h-2 rounded-full bg-electric-purple shrink-0"
                          aria-label="Unread"
                        />
                      )}
                      <h2 className="font-title text-title-md text-main-text">{n.title}</h2>
                    </div>
                    <p className="font-body text-body-md text-secondary-text mt-micro">{n.message}</p>
                    <p className="font-label text-label-sm text-caption-text mt-xs tabular-nums">
                      {formatDateTime(n.createdAt)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-xs shrink-0">
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => markRead(n._id)}
                      className="min-h-[44px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-sm text-main-text hover:border-electric-purple transition-colors"
                    >
                      Mark read
                    </button>
                  )}
                  <Link
                    to={getSafeInternalLink(n.link)}
                    className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center hover:bg-navy-surface transition-colors"
                  >
                    {n.actionLabel || 'Open'}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
