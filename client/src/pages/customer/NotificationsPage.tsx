import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/format';
import { EmptyState } from '../../components/ui/StateViews';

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

  const load = async () => {
    if (!user) return;
    const res = await apiFetch<{ notifications: NotificationDoc[] }>('/users/notifications');
    setItems(res.notifications);
  };

  useEffect(() => {
    load();
  }, [user?.id]);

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
          message="Receive booking confirmations, price drop alerts, and refund updates."
          ctaLabel="Login"
          ctaTo="/login"
        />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-sm md:px-md py-xl flex flex-col gap-md">
      <div className="flex items-center justify-between">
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

      {items.length === 0 ? (
        <EmptyState
          icon="notifications_none"
          title="All caught up"
          message="New ticket alerts and organizer updates will appear here."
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
                  {!n.read && <span className="w-2 h-2 rounded-full bg-vibrant-orange" />}
                  <h2 className="font-title text-title-md text-main-text">{n.title}</h2>
                </div>
                <p className="font-body text-body-md text-muted-text mt-micro">{n.message}</p>
                <p className="font-label text-label-sm text-muted-text mt-xs tabular-nums">
                  {formatDateTime(n.createdAt)}
                </p>
              </div>
              <Link
                to={n.link || '/'}
                className="min-h-[40px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center shrink-0"
              >
                {n.actionLabel || 'Open'}
              </Link>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
