import { useEffect, useState } from 'react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { StatusPill } from '../../components/ui/StatusPill';
import type { ReviewDoc } from '../../types';

interface ReportDoc {
  _id: string;
  targetType: string;
  targetTitle: string;
  organizerName: string;
  reason: string;
  details: string;
  severity: string;
  status: string;
}

export function EventModerationPage() {
  const [reports, setReports] = useState<ReportDoc[]>([]);
  const [reviews, setReviews] = useState<ReviewDoc[]>([]);

  const load = async () => {
    const res = await apiFetch<{ reports: ReportDoc[]; reviews: ReviewDoc[] }>('/admin/moderation').catch(
      () => ({ reports: [], reviews: [] })
    );
    setReports(res.reports);
    setReviews(res.reviews);
  };

  useEffect(() => {
    load();
  }, []);

  const resolve = async (id: string, status: 'RESOLVED' | 'DISMISSED') => {
    await apiFetch(`/admin/moderation/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    load();
  };

  return (
    <AdminLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">
          Trust &amp; Safety Moderation
        </h1>
        <p className="font-body text-body-md text-muted-text">
          Review reported live events, flagged posters, and community review escalations.
        </p>
      </div>

      <section className="flex flex-col gap-md">
        <h2 className="font-headline text-title-md text-main-text">Reported Live Events &amp; Flags</h2>
        {reports.map((rep) => (
          <article key={rep._id} className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col sm:flex-row sm:items-center justify-between gap-md">
            <div className="flex flex-col gap-micro">
              <div className="flex items-center gap-xs">
                <StatusPill label={rep.severity} tone={rep.severity === 'HIGH' ? 'error' : 'warning'} />
                <StatusPill label={rep.status} tone={rep.status === 'OPEN' ? 'purple' : 'success'} />
              </div>
              <h3 className="font-title text-title-md text-main-text">{rep.targetTitle}</h3>
              <p className="font-body text-body-md text-main-text">{rep.reason}</p>
              <p className="font-body text-label-md text-muted-text">{rep.details}</p>
            </div>
            {rep.status === 'OPEN' && (
              <div className="flex gap-xs shrink-0">
                <button
                  type="button"
                  onClick={() => resolve(rep._id, 'RESOLVED')}
                  className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md"
                >
                  Resolve Flag
                </button>
                <button
                  type="button"
                  onClick={() => resolve(rep._id, 'DISMISSED')}
                  className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line font-label text-label-md"
                >
                  Dismiss
                </button>
              </div>
            )}
          </article>
        ))}
      </section>

      <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
        <h2 className="font-headline text-title-md text-main-text">Review Moderation Queue</h2>
        {reviews.map((rev) => (
          <div key={rev._id} className="p-sm rounded-md bg-page-bg border border-border-line flex justify-between items-center gap-sm">
            <div>
              <p className="font-label text-label-lg">{rev.userName} • {rev.eventTitle}</p>
              <p className="font-body text-body-md text-muted-text">{rev.comment}</p>
            </div>
            <StatusPill label={rev.rating + ' ★'} tone="success" />
          </div>
        ))}
      </section>
    </AdminLayout>
  );
}
