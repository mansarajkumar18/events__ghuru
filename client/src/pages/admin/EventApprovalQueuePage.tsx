import { useEffect, useState } from 'react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { StatusPill } from '../../components/ui/StatusPill';
import { formatInr } from '../../lib/format';
import type { EventDoc } from '../../types';

export function EventApprovalQueuePage() {
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [notes, setNotes] = useState('');

  const load = async () => {
    const res = await apiFetch<{ events: EventDoc[] }>('/admin/approvals').catch(() => ({ events: [] }));
    setEvents(res.events);
  };

  useEffect(() => {
    load();
  }, []);

  const decide = async (eventId: string, decision: 'APPROVE' | 'REJECT') => {
    await apiFetch(`/admin/approvals/${eventId}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, notes }),
    });
    setNotes('');
    load();
  };

  return (
    <AdminLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">Event Approval Queue</h1>
        <p className="font-body text-body-md text-muted-text">
          Verify venue permits, organizer KYC, and pricing transparency before publishing events live.
        </p>
      </div>

      <div className="flex flex-col gap-md">
        {events.map((ev) => (
          <article key={ev._id} className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col lg:flex-row lg:items-center justify-between gap-md">
            <div className="flex items-start gap-md">
              <img src={ev.coverImage} alt={ev.title} className="w-28 h-20 rounded-md object-cover shrink-0" />
              <div className="flex flex-col gap-micro">
                <div className="flex flex-wrap items-center gap-xs">
                  <StatusPill
                    label={ev.status.replace(/_/g, ' ')}
                    tone={ev.status === 'LIVE' ? 'success' : ev.status === 'REJECTED' ? 'error' : 'warning'}
                  />
                  <span className="font-label text-label-sm text-muted-text">
                    {ev.category} • {ev.city}
                  </span>
                </div>
                <h2 className="font-title text-title-md text-main-text">{ev.title}</h2>
                <p className="font-body text-body-md text-muted-text">
                  Organizer: {ev.organizerName} • {ev.venueName} • From {formatInr(ev.minPriceInr)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-xs shrink-0">
              {ev.status !== 'LIVE' && (
                <button
                  type="button"
                  onClick={() => decide(ev._id, 'APPROVE')}
                  className="min-h-[44px] px-md rounded-md bg-success text-card-surface font-label text-label-md"
                >
                  Approve &amp; Go Live
                </button>
              )}
              {ev.status !== 'REJECTED' && (
                <button
                  type="button"
                  onClick={() => decide(ev._id, 'REJECT')}
                  className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line text-error font-label text-label-md"
                >
                  Reject / Return
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </AdminLayout>
  );
}
