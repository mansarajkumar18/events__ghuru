import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { StatusPill } from '../../components/ui/StatusPill';
import { CardSkeleton } from '../../components/ui/StateViews';
import { Button, INPUT_CLASS } from '../../components/ui/Primitives';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/format';

interface KycDoc {
  id: string;
  docType: string;
  label: string;
  documentNumber: string | null;
  fileName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REUPLOAD_REQUIRED';
  rejectionReason: string | null;
  expiresAt: string | null;
  updatedAt: string;
}

interface OrgKycProfile {
  brandName: string;
  legalName: string;
  city: string;
  address: string | null;
  gstin: string | null;
  pan: string | null;
  bankName: string | null;
  bankHolderName: string | null;
  bankAccountLast4: string | null;
  ifsc: string | null;
  kycStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  kycNotes: string | null;
  payoutHoldUntil: string | null;
  bankChangeAlert: boolean;
}

const DOC_TYPES = [
  { key: 'PAN', label: 'PAN Card' },
  { key: 'GSTIN', label: 'GST Registration Certificate' },
  { key: 'BUSINESS_REGISTRATION', label: 'Certificate of Incorporation / Business Proof' },
  { key: 'ADDRESS_PROOF', label: 'Registered Business Address Proof' },
  { key: 'BANK_PROOF', label: 'Cancelled Cheque / Bank Statement' },
  { key: 'AUTHORISED_PERSON_ID', label: 'Authorised Signatory ID Proof' },
  { key: 'SIGNED_AGREEMENT', label: 'Signed Organizer Platform Agreement' },
];

export function OrganizerVerificationPage() {
  const { refreshUser } = useAuth();
  const [profile, setProfile] = useState<OrgKycProfile | null>(null);
  const [documents, setDocuments] = useState<KycDoc[]>([]);

  const [brandName, setBrandName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [city, setCity] = useState('Chennai');
  const [address, setAddress] = useState('');
  const [pan, setPan] = useState('');
  const [gstin, setGstin] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankHolderName, setBankHolderName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');

  const [uploadDocType, setUploadDocType] = useState('PAN');
  const [uploadDocNumber, setUploadDocNumber] = useState('');
  const [uploadExpiresAt, setUploadExpiresAt] = useState('');
  const [uploadFileName, setUploadFileName] = useState('');
  const [uploadMimeType, setUploadMimeType] = useState('');
  const [uploadBase64, setUploadBase64] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadKyc = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ organizerProfile: OrgKycProfile | null; documents: KycDoc[] }>(
        '/organizer/kyc/documents'
      );
      if (res.organizerProfile) {
        const p = res.organizerProfile;
        setProfile(p);
        setBrandName(p.brandName || '');
        setLegalName(p.legalName || '');
        setCity(p.city || 'Chennai');
        setAddress(p.address || '');
        setPan(p.pan || '');
        setGstin(p.gstin || '');
        setBankName(p.bankName || '');
        setBankHolderName(p.bankHolderName || p.legalName || '');
        setIfsc(p.ifsc || '');
      }
      setDocuments(res.documents || []);
    } catch {
      // Unauthenticated or initial state before profile creation
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadKyc();
  }, []);

  const handleSubmitProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const res = await apiFetch<{ bankChanged?: boolean }>('/organizer/kyc', {
        method: 'POST',
        body: JSON.stringify({
          brandName,
          legalName,
          city,
          address,
          pan,
          gstin,
          bankName,
          bankHolderName,
          bankAccountNumber: bankAccountNumber || undefined,
          bankAccountLast4: bankAccountNumber ? bankAccountNumber.slice(-4) : profile?.bankAccountLast4,
          ifsc,
        }),
      });
      await refreshUser();
      await loadKyc();
      setMessage(
        res.bankChanged
          ? 'KYC & bank details updated. Note: changing bank details applies a 48-hour payout security hold pending admin re-verification.'
          : 'KYC business details saved and submitted for admin verification.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save KYC details');
    } finally {
      setSaving(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadFileName(file.name);
    setUploadMimeType(file.type || 'image/png');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUploadDoc = async (e: FormEvent) => {
    e.preventDefault();
    setUploading(true);
    setMessage('');
    setError('');
    try {
      await apiFetch('/organizer/kyc/documents', {
        method: 'POST',
        body: JSON.stringify({
          docType: uploadDocType,
          documentNumber: uploadDocNumber || undefined,
          fileName: uploadFileName || `${uploadDocType.toLowerCase()}-proof.png`,
          mimeType: uploadMimeType || 'image/png',
          contentBase64: uploadBase64 || undefined,
          expiresAt: uploadExpiresAt || undefined,
        }),
      });
      setUploadDocNumber('');
      setUploadExpiresAt('');
      setUploadFileName('');
      setUploadBase64('');
      await loadKyc();
      setMessage('Document uploaded and submitted for verification.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <OrganizerLayout>
      <div className="space-y-lg max-w-5xl">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">Organizer KYC &amp; Bank Verification</h1>
          <p className="font-body text-body-md text-muted-text mt-micro">
            Verified KYC is required before publishing paid events or receiving payouts
          </p>
        </div>
        {profile && (
          <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-wrap items-center justify-between gap-sm">
            <div>
              <p className="font-label text-label-sm uppercase text-muted-text">Overall KYC Status</p>
              <div className="flex items-center gap-xs mt-micro">
                <StatusPill
                  label={profile.kycStatus}
                  tone={
                    profile.kycStatus === 'VERIFIED'
                      ? 'success'
                      : profile.kycStatus === 'PENDING'
                        ? 'warning'
                        : 'error'
                  }
                />
                {profile.kycNotes && <span className="font-body text-label-md text-muted-text">{profile.kycNotes}</span>}
              </div>
            </div>
            {profile.payoutHoldUntil && new Date(profile.payoutHoldUntil).getTime() > Date.now() && (
              <div className="font-label text-label-sm text-error bg-error/10 px-sm py-xs rounded-md">
                48h bank-change payout hold active until {formatDateTime(profile.payoutHoldUntil)}
              </div>
            )}
          </div>
        )}

        {message && (
          <div className="p-sm rounded-lg bg-success/15 text-main-text font-body text-body-md">{message}</div>
        )}
        {error && <div className="p-sm rounded-lg bg-error/15 text-error font-body text-body-md">{error}</div>}

        <form
          onSubmit={handleSubmitProfile}
          className="bg-card-surface border border-border-line rounded-lg p-lg space-y-md"
        >
          <h2 className="font-headline text-title-md text-main-text">Business &amp; Payout Bank Profile</h2>
          {loading ? (
            <CardSkeleton count={1} />
          ) : (
            <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
            <label className="text-sm">
              <span className="block font-label text-label-md text-main-text mb-micro">Brand Name *</span>
              <input
                required
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className={INPUT_CLASS}
              />
            </label>
            <label className="text-sm">
              <span className="block font-label text-label-md text-main-text mb-micro">Legal Entity Name *</span>
              <input
                required
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                className={INPUT_CLASS}
              />
            </label>
            <label className="text-sm">
              <span className="block font-label text-label-md text-main-text mb-micro">Primary City</span>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={INPUT_CLASS}
              />
            </label>
            <label className="text-sm">
              <span className="block font-label text-label-md text-main-text mb-micro">Registered Address</span>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className={INPUT_CLASS}
              />
            </label>
            <label className="text-sm">
              <span className="block font-label text-label-md text-main-text mb-micro">PAN Number</span>
              <input
                value={pan}
                onChange={(e) => setPan(e.target.value.toUpperCase())}
                placeholder="10-character PAN"
                className={INPUT_CLASS}
              />
            </label>
            <label className="text-sm">
              <span className="block font-label text-label-md text-main-text mb-micro">GSTIN (if applicable)</span>
              <input
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                placeholder="15-character GSTIN"
                className={INPUT_CLASS}
              />
            </label>
            <label className="text-sm">
              <span className="block font-label text-label-md text-main-text mb-micro">Bank Name</span>
              <input
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className={INPUT_CLASS}
              />
            </label>
            <label className="text-sm">
              <span className="block font-label text-label-md text-main-text mb-micro">Account Holder Name</span>
              <input
                value={bankHolderName}
                onChange={(e) => setBankHolderName(e.target.value)}
                className={INPUT_CLASS}
              />
            </label>
            <label className="text-sm">
              <span className="block font-label text-label-md text-main-text mb-micro">
                Bank Account Number {profile?.bankAccountLast4 ? `(current ••••${profile.bankAccountLast4})` : ''}
              </span>
              <input
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
                placeholder="Enter full account number to set or update"
                className={INPUT_CLASS}
              />
            </label>
            <label className="text-sm">
              <span className="block font-label text-label-md text-main-text mb-micro">IFSC Code</span>
              <input
                value={ifsc}
                onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                placeholder="11-character IFSC"
                className={INPUT_CLASS}
              />
            </label>
          </div>
          <Button type="submit" variant="primary" size="md" disabled={saving}>
            {saving ? 'Saving...' : 'Save & Submit KYC Profile'}
          </Button>
            </>
          )}
        </form>

        {/* Per-Document Status + Re-upload Workbench */}
        <div className="bg-card-surface border border-border-line rounded-lg p-lg space-y-md">
          <h2 className="font-headline text-title-md text-main-text">Verification Documents Checklist</h2>
          {documents.length === 0 && (
            <p className="font-body text-label-md text-muted-text">
              Save your Business &amp; Payout Bank Profile above to generate your verification checklist, then upload each document below.
            </p>
          )}
          {documents.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
              {documents.map((doc) => (
                <div key={doc.id} className="p-sm rounded-lg border border-border-line bg-page-bg space-y-micro">
                  <div className="flex items-center justify-between gap-xs">
                    <span className="font-title text-label-lg text-main-text">{doc.label}</span>
                    <StatusPill
                      label={doc.status}
                      tone={
                        doc.status === 'APPROVED'
                          ? 'success'
                          : doc.status === 'PENDING'
                            ? 'warning'
                            : 'error'
                      }
                    />
                  </div>
                  <p className="font-body text-label-md text-muted-text">
                    File: {doc.fileName} {doc.documentNumber ? `• Ref: ${doc.documentNumber}` : ''}
                  </p>
                  {doc.rejectionReason && (
                    <p className="font-label text-label-sm text-error">
                      Admin Feedback: {doc.rejectionReason}
                    </p>
                  )}
                  {(doc.status === 'REJECTED' || doc.status === 'REUPLOAD_REQUIRED') && (
                    <button
                      type="button"
                      onClick={() => setUploadDocType(doc.docType)}
                      className="min-h-[36px] font-label text-label-sm text-electric-purple underline"
                    >
                      Select to Re-upload Updated Copy
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleUploadDoc} className="pt-sm border-t border-border-line space-y-sm">
            <h3 className="font-headline text-title-md text-main-text">Upload or Re-upload a KYC Document</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-sm items-end">
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm text-muted-text">Document Type</span>
                <select
                  value={uploadDocType}
                  onChange={(e) => setUploadDocType(e.target.value)}
                  className={INPUT_CLASS}
                >
                  {DOC_TYPES.map((dt) => (
                    <option key={dt.key} value={dt.key}>
                      {dt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm text-muted-text">Reference / Number</span>
                <input
                  value={uploadDocNumber}
                  onChange={(e) => setUploadDocNumber(e.target.value)}
                  placeholder="Document reference / number"
                  className={INPUT_CLASS}
                />
              </label>
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm text-muted-text">Expiry Date (optional)</span>
                <input
                  type="date"
                  value={uploadExpiresAt}
                  onChange={(e) => setUploadExpiresAt(e.target.value)}
                  aria-label="Document expiry date"
                  className={INPUT_CLASS}
                />
              </label>
              <label className="min-h-[44px] px-sm rounded-md border border-dashed border-border-line bg-page-bg hover:border-electric-purple cursor-pointer flex items-center justify-between gap-xs font-label text-label-md text-main-text transition">
                <span className="inline-flex items-center gap-xs truncate">
                  <span className="material-symbols-outlined text-[18px] text-electric-purple">upload_file</span>
                  <span className="truncate">{uploadFileName || 'Choose PDF / Image'}</span>
                </span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            </div>
            <Button type="submit" variant="navy" size="md" disabled={uploading}>
              {uploading ? 'Uploading...' : 'Upload Document'}
            </Button>
          </form>
        </div>
      </div>
    </OrganizerLayout>
  );
}
