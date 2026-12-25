import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';

interface MyAlertItem {
  id: string;
  city: string;
  category: string | null;
  mood: string | null;
  queryText: string | null;
  maxPriceInr: number | null;
  createdAt: string;
}

export function SavedSearchAlertsManager() {
  const [alerts, setAlerts] = useState<MyAlertItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ alerts: MyAlertItem[] }>('/events/alerts/my')
      .then((res) => setAlerts(res.alerts || []))
      .catch(() => setAlerts([]))
      .finally(() => setLoading(false));
  }, []);

  const handleDelete = async (id: string) => {
    await apiFetch(`/events/alerts/${id}`, { method: 'DELETE' }).catch(() => {});
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  };

  if (loading) return null;
  return (
    <div className="flex flex-col gap-xs pt-sm border-t border-border-line">
      <div className="flex items-center justify-between">
        <span className="font-label text-label-sm uppercase text-secondary-text">
          Saved Search Alerts ({alerts.length})
        </span>
      </div>
      {alerts.length === 0 ? (
        <p className="font-body text-body-sm text-secondary-text">
          No saved alerts yet. Save one from Explore or zero-result searches to get notified when new shows drop.
        </p>
      ) : (
        alerts.map((a) => (
          <div
            key={a.id}
            className="p-xs px-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-xs"
          >
            <div className="min-w-0">
              <p className="font-label text-label-md text-main-text truncate">
                {a.category || 'All categories'} in {a.city}
                {a.maxPriceInr ? ` • ≤ ₹${a.maxPriceInr}` : ''}
              </p>
              {(a.queryText || a.mood) && (
                <p className="font-body text-caption text-secondary-text truncate">
                  {[a.queryText ? `"${a.queryText}"` : '', a.mood || ''].filter(Boolean).join(' • ')}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => handleDelete(a.id)}
              aria-label="Remove search alert"
              className="min-h-[36px] px-xs font-label text-label-sm text-error hover:underline shrink-0"
            >
              Remove
            </button>
          </div>
        ))
      )}
    </div>
  );
}

export function SavedSearchAlertBox({
  city = 'All',
  category,
  mood,
  queryText,
  maxPriceInr,
  defaultEmail,
  heading = 'Get notified when matching events launch',
  description = 'Save this search and we will email you as soon as verified organizers publish matching shows.',
  compact = false,
}: {
  city?: string;
  category?: string | null;
  mood?: string | null;
  queryText?: string | null;
  maxPriceInr?: number | null;
  defaultEmail?: string | null;
  heading?: string;
  description?: string;
  compact?: boolean;
}) {
  const [email, setEmail] = useState(defaultEmail || '');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    setErrorMsg('');
    try {
      const res = await apiFetch<{ saved: boolean; deduplicated?: boolean }>('/events/alerts', {
        method: 'POST',
        body: JSON.stringify({
          email,
          city: city || 'All',
          category: category && category !== 'All' ? category : undefined,
          mood: mood || undefined,
          queryText: queryText || undefined,
          maxPriceInr: maxPriceInr ?? undefined,
        }),
      });
      setSavedMsg(
        res.deduplicated
          ? `You already have an active alert for this search (${email.trim()}).`
          : `Alert saved for ${email.trim()}. We will notify you when matching events go live.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save search alert.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={`bg-purple-light/50 border border-electric-purple/25 rounded-lg flex flex-col gap-xs ${
        compact ? 'p-sm' : 'p-md md:p-lg'
      }`}
    >
      <div className="flex flex-col gap-micro">
        <span className="font-label text-label-sm uppercase text-purple-deep inline-flex items-center gap-micro">
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            notifications_active
          </span>
          Saved Search Alert
        </span>
        <h3 className={`font-title text-main-text ${compact ? 'text-label-lg' : 'text-headline-md'}`}>
          {heading}
        </h3>
        <p className="font-body text-body-sm text-secondary-text">{description}</p>
      </div>

      <form onSubmit={handleSave} className="flex flex-col sm:flex-row gap-xs pt-micro">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          aria-label="Email for saved search alert"
          className="flex-1 min-h-[44px] px-sm rounded-md border border-border-line bg-card-surface text-body-md text-main-text focus:outline-none focus:border-electric-purple"
        />
        <button
          type="submit"
          disabled={saving}
          className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:bg-purple-deep transition whitespace-nowrap disabled:opacity-60"
        >
          {saving ? 'Saving...' : 'Save Alert'}
        </button>
      </form>

      {(savedMsg || errorMsg) && (
        <p role="status" className={`font-body text-body-sm ${errorMsg ? 'text-error' : 'text-success'}`}>
          {errorMsg || savedMsg}
        </p>
      )}
    </div>
  );
}
