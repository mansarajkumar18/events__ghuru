import { useEffect, useState } from 'react';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch } from '../../lib/api';
import { StatusPill } from '../../components/ui/StatusPill';

interface OrganizerRow {
  id: string;
  brandName: string;
  legalName: string;
  gstin?: string | null;
  pan?: string | null;
  bankName?: string | null;
  bankAccountLast4?: string | null;
  kycStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  commissionRate: number;
  user: { name: string; email: string; city: string };
}

export function OrganizerManagementPage() {
  const [organizers, setOrganizers] = useState<OrganizerRow[]>([]);

  const load = async () => {
    const res = await apiFetch<{ organizers: OrganizerRow[] }>('/admin/organizers').catch(() => ({
      organizers: [],
    }));
    setOrganizers(res.organizers);
  };

  useEffect(() => {
    load();
  }, []);

  const updateKyc = async (id: string, kycStatus: 'VERIFIED' | 'REJECTED') => {
    await apiFetch(`/admin/organizers/${id}/kyc`, {
      method: 'PATCH',
      body: JSON.stringify({ kycStatus }),
    });
    load();
  };

  return (
    <AdminLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">
          Organizer Management &amp; KYC
        </h1>
        <p className="font-body text-body-md text-muted-text">
          Verify GSTIN, PAN, and settlement bank details for platform organizers.
        </p>
      </div>

      <div className="flex flex-col gap-md">
        {organizers.map((org) => (
          <article key={org.id} className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col lg:flex-row lg:items-center justify-between gap-md">
            <div className="flex flex-col gap-micro">
              <div className="flex items-center gap-xs">
                <h2 className="font-title text-title-md text-main-text">{org.brandName}</h2>
                <StatusPill
                  label={org.kycStatus}
                  tone={org.kycStatus === 'VERIFIED' ? 'success' : org.kycStatus === 'REJECTED' ? 'error' : 'warning'}
                />
              </div>
              <p className="font-body text-body-md text-muted-text">
                {org.legalName} • Contact: {org.user.name} ({org.user.email})
              </p>
              <p className="font-label text-label-sm text-muted-text tabular-nums">
                GSTIN: {org.gstin || '—'} • PAN: {org.pan || '—'} • Bank: {org.bankName || '—'} •••• {org.bankAccountLast4 || '—'}
              </p>
            </div>
            <div className="flex gap-xs shrink-0">
              {org.kycStatus !== 'VERIFIED' && (
                <button
                  type="button"
                  onClick={() => updateKyc(org.id, 'VERIFIED')}
                  className="min-h-[44px] px-md rounded-md bg-success text-card-surface font-label text-label-md"
                >
                  Verify KYC
                </button>
              )}
              {org.kycStatus !== 'REJECTED' && (
                <button
                  type="button"
                  onClick={() => updateKyc(org.id, 'REJECTED')}
                  className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line text-error font-label text-label-md"
                >
                  Reject
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </AdminLayout>
  );
}
