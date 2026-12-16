import { useState } from 'react';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';

interface ScanResult {
  valid: boolean;
  status: string;
  message: string;
  ticket?: {
    ticketCode: string;
    holderName: string;
    tierName: string;
    seatLabel?: string;
    gateName?: string;
    booking: { bookingCode: string; eventTitle: string };
  };
}

export function QrScannerPage() {
  const [code, setCode] = useState('EG-84920A-T1');
  const [gateName, setGateName] = useState('Gate 2 — Gold Zone');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(false);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<ScanResult>('/organizer/scanner/verify', {
        method: 'POST',
        body: JSON.stringify({ code, gateName }),
      });
      setResult(res);
    } catch (err) {
      setResult({
        valid: false,
        status: 'INVALID',
        message: err instanceof Error ? err.message : 'Ticket verification failed',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <OrganizerLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">Gate QR Scanner</h1>
        <p className="font-body text-body-md text-muted-text">
          Verify QR payloads &amp; ticket codes against the PostgreSQL Ticket Registry in real time.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <form
          onSubmit={handleVerify}
          className="lg:col-span-6 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md"
        >
          <div className="aspect-video rounded-lg bg-deep-navy text-card-surface flex flex-col items-center justify-center gap-sm border-2 border-dashed border-electric-purple/60">
            <span className="material-symbols-outlined text-[54px] text-vibrant-orange">
              qr_code_scanner
            </span>
            <p className="font-label text-label-md text-purple-light">
              Camera / Handheld Scanner Ready
            </p>
          </div>

          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Gate Name</span>
            <input
              type="text"
              value={gateName}
              onChange={(e) => setGateName(e.target.value)}
              className="h-[48px] px-sm rounded-md border border-border-line"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Ticket Code or QR JSON Payload *</span>
            <input
              required
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="EG-84920A-T1"
              className="h-[48px] px-sm rounded-md border border-border-line font-price"
            />
          </label>

          <div className="flex flex-wrap gap-xs">
            <button
              type="button"
              onClick={() => setCode('EG-84920A-T1')}
              className="px-sm py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm"
            >
              Valid Sample: EG-84920A-T1
            </button>
            <button
              type="button"
              onClick={() => setCode('EG-71042C-T1')}
              className="px-sm py-micro rounded-full bg-warning/15 text-main-text font-label text-label-sm"
            >
              Already Scanned Sample: EG-71042C-T1
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="min-h-[48px] rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg"
          >
            {loading ? 'Verifying...' : 'Scan & Check In Ticket'}
          </button>
        </form>

        <div className="lg:col-span-6">
          {result && (
            <div
              className={`rounded-lg p-lg border-2 flex flex-col gap-sm ${
                result.valid
                  ? 'bg-success/10 border-success text-main-text'
                  : 'bg-error/10 border-error text-main-text'
              }`}
            >
              <div className="flex items-center gap-sm">
                <span
                  className={`material-symbols-outlined text-[36px] ${
                    result.valid ? 'text-success' : 'text-error'
                  }`}
                >
                  {result.valid ? 'check_circle' : 'cancel'}
                </span>
                <div>
                  <p className="font-label text-label-sm uppercase">{result.status}</p>
                  <h2 className="font-headline text-headline-md">{result.message}</h2>
                </div>
              </div>
              {result.ticket && (
                <div className="bg-card-surface rounded-md p-md border border-border-line mt-xs flex flex-col gap-micro">
                  <p className="font-title text-title-md">
                    {result.ticket.holderName} — {result.ticket.tierName}{' '}
                    {result.ticket.seatLabel ? `(${result.ticket.seatLabel})` : ''}
                  </p>
                  <p className="font-body text-body-md text-muted-text">
                    {result.ticket.booking.eventTitle} • {result.ticket.ticketCode}
                  </p>
                  {result.ticket.gateName && (
                    <p className="font-label text-label-sm text-electric-purple">
                      Gate: {result.ticket.gateName}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </OrganizerLayout>
  );
}
