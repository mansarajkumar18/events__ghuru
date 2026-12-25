import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { StatusPill } from '../../components/ui/StatusPill';
import { formatDateTimeIst } from '../../lib/format';
import { CardSkeleton, EmptyState } from '../../components/ui/StateViews';

interface GroupListItem {
  id: string;
  code: string;
  name: string;
  status: string;
  payMode: string;
  maxMembers: number;
  paymentDeadlineAt: string;
  members: Array<{ id: string; paymentStatus: string }>;
  event: { id: string; slug: string; title: string; city: string; dateDisplay: string } | null;
}

export function GroupListPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const preselectedEventId = params.get('event') || '';

  const [events, setEvents] = useState<EventDoc[]>([]);
  const [groups, setGroups] = useState<GroupListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [eventId, setEventId] = useState(preselectedEventId);
  const [name, setName] = useState('');
  const [payMode, setPayMode] = useState<'SPLIT' | 'HOST_PAYS_ALL'>('SPLIT');
  const [maxMembers, setMaxMembers] = useState(6);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([
      apiFetch<{ events: EventDoc[] }>('/events?city=All&limit=30').catch(() => ({ events: [] })),
      user ? apiFetch<{ groups: GroupListItem[] }>('/groups/my').catch(() => ({ groups: [] })) : Promise.resolve({ groups: [] }),
    ])
      .then(([evRes, grpRes]) => {
        setEvents(evRes.events || []);
        setGroups(grpRes.groups || []);
        if (!eventId && evRes.events?.[0]?._id) setEventId(evRes.events[0]._id);
      })
      .finally(() => setLoading(false));
  }, [user?.id]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate(`/login?returnTo=${encodeURIComponent(`/groups${eventId ? `?event=${eventId}` : ''}`)}`);
      return;
    }
    setCreating(true);
    setErr('');
    try {
      const res = await apiFetch<{ group: { code: string } }>('/groups', {
        method: 'POST',
        body: JSON.stringify({ eventId, name, payMode, maxMembers, deadlineHours: 24 }),
      });
      navigate(`/groups/${res.group.code}`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to create group outing.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-xl eg-page-enter">
      <div>
        <span className="px-sm py-micro rounded-full bg-purple-light text-purple-deep font-label text-label-sm uppercase">
          Group Ghuru
        </span>
        <h1 className="font-headline text-headline-lg text-main-text mt-xs">
          Plan Together, Vote &amp; Split Shares
        </h1>
        <p className="font-body text-body-md text-secondary-text max-w-2xl">
          Create a shared outing invite link, let friends vote on ticket tiers, lock the winning option, and track everyone&apos;s share transparently.
        </p>
      </div>

      <section className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg shadow-sm">
        <h2 className="font-title text-title-md text-main-text mb-sm">Start a New Group Outing</h2>
        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-12 gap-sm items-end">
          <label className="md:col-span-4 flex flex-col gap-micro">
            <span className="font-label text-label-sm uppercase text-secondary-text">Event</span>
            <select
              value={eventId}
              onChange={(e) => setEventId(e.target.value)}
              className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md text-main-text"
            >
              {events.map((ev) => (
                <option key={ev._id} value={ev._id}>
                  {ev.title} ({ev.city})
                </option>
              ))}
            </select>
          </label>
          <label className="md:col-span-3 flex flex-col gap-micro">
            <span className="font-label text-label-sm uppercase text-secondary-text">Group Name</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Saturday Crew"
              className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md text-main-text"
            />
          </label>
          <label className="md:col-span-2 flex flex-col gap-micro">
            <span className="font-label text-label-sm uppercase text-secondary-text">Pay Mode</span>
            <select
              value={payMode}
              onChange={(e) => setPayMode(e.target.value as 'SPLIT' | 'HOST_PAYS_ALL')}
              className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md text-main-text"
            >
              <option value="SPLIT">Split Per Person</option>
              <option value="HOST_PAYS_ALL">Host Covers All</option>
            </select>
          </label>
          <label className="md:col-span-1 flex flex-col gap-micro">
            <span className="font-label text-label-sm uppercase text-secondary-text">Max</span>
            <input
              type="number"
              min={2}
              max={20}
              value={maxMembers}
              onChange={(e) => setMaxMembers(Number(e.target.value))}
              className="min-h-[44px] px-xs rounded-md border border-border-line bg-page-bg text-body-md text-main-text tabular-nums"
            />
          </label>
          <button
            type="submit"
            disabled={creating || !eventId}
            className="md:col-span-2 min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md hover:bg-purple-deep transition disabled:opacity-60"
          >
            {user ? (creating ? 'Creating...' : 'Create Group') : 'Sign In & Create'}
          </button>
        </form>
        {err && <p role="alert" className="font-body text-body-sm text-error mt-xs">{err}</p>}
      </section>

      <section className="flex flex-col gap-md">
        <h2 className="font-headline text-headline-md text-main-text">Your Group Outings</h2>
        {loading ? (
          <CardSkeleton count={2} />
        ) : !user ? (
          <EmptyState
            icon="groups"
            title="Sign in to manage your groups"
            message="Create a group or open a friend's invite link to vote and split ticket costs."
            ctaLabel="Sign In"
            ctaTo="/login?returnTo=/groups"
          />
        ) : groups.length === 0 ? (
          <EmptyState
            icon="groups"
            title="No group outings yet"
            message="Pick a live event above to create your first Group Ghuru invite link."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
            {groups.map((g) => {
              const active = g.members.filter((m) => m.paymentStatus !== 'DROPPED');
              const paid = active.filter(
                (m) => m.paymentStatus === 'PAID' || m.paymentStatus === 'COVERED_BY_HOST'
              );
              return (
                <Link
                  key={g.id}
                  to={`/groups/${g.code}`}
                  className="bg-card-surface border border-border-line rounded-lg p-md shadow-sm eg-card-hover flex flex-col gap-xs"
                >
                  <div className="flex items-center justify-between gap-xs">
                    <span className="font-label text-label-sm text-purple-deep tabular-nums">{g.code}</span>
                    <StatusPill
                      label={g.status}
                      tone={g.status === 'CONFIRMED' ? 'success' : g.status === 'EXPIRED' ? 'error' : 'purple'}
                    />
                  </div>
                  <h3 className="font-title text-title-md text-main-text">{g.name}</h3>
                  {g.event && (
                    <p className="font-body text-body-sm text-secondary-text truncate">
                      {g.event.title} • {g.event.city}
                    </p>
                  )}
                  <p className="font-label text-label-sm text-secondary-text tabular-nums">
                    {paid.length}/{active.length} paid • Deadline {formatDateTimeIst(g.paymentDeadlineAt)}
                  </p>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
