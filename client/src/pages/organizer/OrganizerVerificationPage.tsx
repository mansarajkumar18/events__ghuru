import { useState } from 'react';
import { Link } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/api';
import { StatusPill } from '../../components/ui/StatusPill';

export function OrganizerVerificationPage() {
  const { user, refreshUser } = useAuth();
  const org = user?.organizerProfile;

  const [brandName, setBrandName] = useState(org?.brandName || '');
  const [legalName, setLegalName] = useState(org?.legalName || '');
  const [gstin, setGstin] = useState(org?.gstin || '');
  const [pan, setPan] = useState(org?.pan || '');
  const [bankName, setBankName] = useState(org?.bankName || 'HDFC Bank');
  const [bankAccountLast4, setBankAccountLast4] = useState(org?.bankAccountLast4 || '');
  const [ifsc, setIfsc] = useState(org?.ifsc || '');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await apiFetch('/organizer/kyc', {
        method: 'POST',
        body: JSON.stringify({
          brandName,
          legalName,
          gstin,
          pan,
          bankName,
          bankAccountLast4,
          ifsc,
        }),
      });
      await refreshUser();
      setMsg('KYC & settlement bank details submitted for Admin verification!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed');
    }
  };

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Organizer Verification (KYC)
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Verify your Indian business entity &amp; settlement bank account for weekly payouts.
          </p>
        </div>
        {org && (
          <StatusPill
            label={`KYC ${org.kycStatus}`}
            tone={org.kycStatus === 'VERIFIED' ? 'success' : org.kycStatus === 'REJECTED' ? 'error' : 'warning'}
          />
        )}
      </div>

      {!user ? (
        <div className="bg-card-surface border border-border-line rounded-lg p-lg">
          <p className="font-body text-body-md">
            Please <Link to="/login" className="text-electric-purple font-label underline">sign in</Link> to submit organizer KYC.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-2 gap-lg">
          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
            <h2 className="font-headline text-title-md text-main-text">1. Business &amp; Tax Details</h2>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Brand / Studio Name *</span>
              <input
                required
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Noise & Grains Live"
                className="h-[48px] px-sm rounded-md border border-border-line"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Legal Entity Name *</span>
              <input
                required
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Noise & Grains Entertainment Pvt Ltd"
                className="h-[48px] px-sm rounded-md border border-border-line"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-md">GSTIN</span>
                <input
                  type="text"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  placeholder="33AAACN4821F1Z5"
                  className="h-[48px] px-sm rounded-md border border-border-line uppercase"
                />
              </label>
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-md">PAN</span>
                <input
                  type="text"
                  value={pan}
                  onChange={(e) => setPan(e.target.value)}
                  placeholder="AAACN4821F"
                  className="h-[48px] px-sm rounded-md border border-border-line uppercase"
                />
              </label>
            </div>
          </section>

          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
            <h2 className="font-headline text-title-md text-main-text">2. Settlement Bank Account</h2>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Bank Name</span>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="h-[48px] px-sm rounded-md border border-border-line"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-md">Account Number (Last 4 / Full)</span>
                <input
                  type="text"
                  value={bankAccountLast4}
                  onChange={(e) => setBankAccountLast4(e.target.value)}
                  placeholder="4821"
                  className="h-[48px] px-sm rounded-md border border-border-line tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-md">IFSC Code</span>
                <input
                  type="text"
                  value={ifsc}
                  onChange={(e) => setIfsc(e.target.value)}
                  placeholder="HDFC0000142"
                  className="h-[48px] px-sm rounded-md border border-border-line uppercase"
                />
              </label>
            </div>

            {msg && <p className="font-label text-label-md text-success">{msg}</p>}
            {error && <p className="font-label text-label-md text-error">{error}</p>}

            <button
              type="submit"
              className="mt-auto min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg"
            >
              Submit KYC for Verification
            </button>
          </section>
        </form>
      )}
    </OrganizerLayout>
  );
}
