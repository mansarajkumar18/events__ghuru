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

export function NotificationsPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<NotificationDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
    await apiFetch(`/users/notifications/${id}/read`, { method: 'PATCH' });
    setItems((prev) => prev.map((n) => (n._id === id ? { ...n, read: true } : n)));
  };

  const markAllRead = async () => {
    await apiFetch('/users/notifications/read-all', { method: 'PATCH' });
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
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

  return (
    <div className="max-w-3xl mx-auto px-sm md:px-md py-xl flex flex-col gap-md">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <h1 className="font-headline text-headline-lg text-main-text">Notifications</h1>
        {items.some((i) => !i.read) && (
          <button
            type="button"
            onClick={markAllRead}
            className="min-h-[40px] px-md rounded-md bg-purple-light text-electric-purple font-label text-label-md"
          >
            Mark all as read
          </button>
        )}
      </div>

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
      ) : (
        <div className="flex flex-col gap-sm">
          {items.map((n) => (
            <article
              key={n._id}
              className={`bg-card-surface border rounded-lg p-md flex flex-col sm:flex-row sm:items-center justify-between gap-sm ${
                n.read ? 'border-border-line' : 'border-electric-purple bg-purple-light/20'
              }`}
            >
              <div>
                <div className="flex items-center gap-xs">
                  {!n.read && (
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-electric-purple shrink-0"
                      aria-label="Unread"
                    />
                  )}
                  <h2 className="font-title text-title-md text-main-text">{n.title}</h2>
                </div>
                <p className="font-body text-body-md text-muted-text mt-micro">{n.message}</p>
                <p className="font-label text-label-sm text-muted-text mt-xs tabular-nums">
                  {formatDateTime(n.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-xs shrink-0">
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => markRead(n._id)}
                    className="min-h-[40px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-sm text-main-text"
                  >
                    Mark read
                  </button>
                )}
                <Link
                  to={n.link || '/'}
                  className="min-h-[40px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center"
                >
                  {n.actionLabel || 'Open'}
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
