import { useEffect, useRef, useState } from 'react';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { StatusPill } from '../../components/ui/StatusPill';
import { apiFetch } from '../../lib/api';

interface ScanResult {
  valid: boolean;
  status: string;
  message: string;
  checkedAt?: string;
  ticket?: {
    ticketCode: string;
    holderName: string;
    tierName: string;
    seatLabel?: string;
    gateName?: string;
    booking: { bookingCode: string; eventTitle: string };
  };
}

interface QueuedScan {
  id: string;
  code: string;
  gateName: string;
  queuedAt: string;
}

const QUEUE_KEY = 'eg_scanner_offline_queue_v1';

function playScanTone(kind: 'valid' | 'error') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    if (kind === 'valid') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1174, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.23);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, ctx.currentTime);
      osc.frequency.setValueAtTime(180, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.29);
    }
  } catch {
    // ignore browsers blocking audio without gesture
  }
}

export function QrScannerPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [code, setCode] = useState('');
  const [gateName, setGateName] = useState('Main Entry Gate');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [history, setHistory] = useState<ScanResult[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<QueuedScan[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [highContrastGate, setHighContrastGate] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    try {
      const saved = localStorage.getItem(QUEUE_KEY);
      if (saved) setOfflineQueue(JSON.parse(saved));
    } catch {
      // ignore
    }
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const persistQueue = (next: QueuedScan[]) => {
    setOfflineQueue(next);
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const verifyOne = async (rawCode: string, gate: string) => {
    const res = await apiFetch<ScanResult>('/organizer/scanner/verify', {
      method: 'POST',
      body: JSON.stringify({ code: rawCode.trim(), gateName: gate }),
    });
    return { ...res, checkedAt: new Date().toLocaleTimeString('en-IN') };
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setLoading(true);
    try {
      const res = await verifyOne(code, gateName);
      setResult(res);
      setHistory((prev) => [res, ...prev].slice(0, 25));
      if (soundEnabled) playScanTone(res.valid ? 'valid' : 'error');
      if (res.valid) setCode('');
    } catch (err) {
      const isNetwork = !navigator.onLine || (err instanceof TypeError && /fetch|network/i.test(err.message));
      if (isNetwork) {
        const queued: QueuedScan = {
          id: `${Date.now()}`,
          code: code.trim(),
          gateName,
          queuedAt: new Date().toLocaleTimeString('en-IN'),
        };
        persistQueue([queued, ...offlineQueue]);
        setResult({
          valid: false,
          status: 'QUEUED_OFFLINE',
          message: 'Network unavailable — scan queued locally. Click Sync Queue once online.',
        });
        if (soundEnabled) playScanTone('error');
        setCode('');
      } else {
        const fail: ScanResult = {
          valid: false,
          status: 'INVALID',
          message: err instanceof Error ? err.message : 'Ticket verification failed',
          checkedAt: new Date().toLocaleTimeString('en-IN'),
        };
        setResult(fail);
        setHistory((prev) => [fail, ...prev].slice(0, 25));
        if (soundEnabled) playScanTone('error');
      }
    } finally {
      setLoading(false);
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  };

  const syncQueue = async () => {
    if (offlineQueue.length === 0) return;
    setSyncing(true);
    const remaining: QueuedScan[] = [];
    for (const item of offlineQueue) {
      try {
        const res = await verifyOne(item.code, item.gateName);
        setHistory((prev) => [res, ...prev].slice(0, 25));
      } catch {
        remaining.push(item);
      }
    }
    persistQueue(remaining);
    setSyncing(false);
  };

  const validCount = history.filter((h) => h.valid).length;
  const deniedCount = history.filter((h) => !h.valid && h.status !== 'QUEUED_OFFLINE').length;

  return (
    <OrganizerLayout>
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <div className="flex flex-wrap items-center gap-xs">
            <h1 className="font-headline text-headline-lg text-main-text">Gate QR Scanner</h1>
            <StatusPill
              label={isOnline ? 'Online' : 'Offline Mode'}
              tone={isOnline ? 'success' : 'warning'}
            />
          </div>
          <p className="font-body text-body-md text-muted-text">
            Real-time QR validation against your events. Offline scans queue safely until reconnected.
          </p>
        </div>
        <div className="flex flex-wrap gap-xs">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface text-main-text font-label text-label-md inline-flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {soundEnabled ? 'volume_up' : 'volume_off'}
            </span>
            {soundEnabled ? 'Beep On' : 'Beep Off'}
          </button>
          <button
            type="button"
            onClick={() => setHighContrastGate((v) => !v)}
            className={`min-h-[44px] px-md rounded-md border font-label text-label-md inline-flex items-center gap-xs ${
              highContrastGate
                ? 'bg-deep-navy text-card-surface border-deep-navy'
                : 'bg-card-surface text-main-text border-border-line'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              contrast
            </span>
            {highContrastGate ? 'Standard Mode' : 'Gate Contrast'}
          </button>
          {offlineQueue.length > 0 && (
            <button
              type="button"
              disabled={syncing}
              onClick={syncQueue}
              className="min-h-[44px] px-md rounded-md bg-warning/20 border border-warning/40 text-main-text font-label text-label-md"
            >
              {syncing ? 'Syncing...' : `Sync Offline Queue (${offlineQueue.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Live Gate Session Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-sm">
        <div className="bg-card-surface border border-border-line rounded-lg p-md flex items-center justify-between">
          <span className="font-label text-label-sm uppercase text-muted-text">Checked In (Session)</span>
          <strong className="font-headline text-title-lg text-success tabular-nums">{validCount}</strong>
        </div>
        <div className="bg-card-surface border border-border-line rounded-lg p-md flex items-center justify-between">
          <span className="font-label text-label-sm uppercase text-muted-text">Denied / Duplicate</span>
          <strong className="font-headline text-title-lg text-error tabular-nums">{deniedCount}</strong>
        </div>
        <div className="bg-card-surface border border-border-line rounded-lg p-md flex items-center justify-between">
          <span className="font-label text-label-sm uppercase text-muted-text">Queued Offline</span>
          <strong className="font-headline text-title-lg text-warning tabular-nums">{offlineQueue.length}</strong>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <form
          onSubmit={handleVerify}
          className={`lg:col-span-6 rounded-lg p-lg flex flex-col gap-md border ${
            highContrastGate
              ? 'bg-deep-navy text-card-surface border-electric-purple'
              : 'bg-card-surface text-main-text border-border-line'
          }`}
        >
          <div className="aspect-video rounded-lg bg-deep-navy text-card-surface flex flex-col items-center justify-center gap-xs border-2 border-dashed border-electric-purple/60 p-md text-center">
            <span className="material-symbols-outlined text-[48px] text-purple-light" aria-hidden="true">
              qr_code_scanner
            </span>
            <p className="font-label text-label-md text-card-surface">
              Handheld USB/Bluetooth Scanner or Manual Entry Ready
            </p>
            <p className="font-body text-label-sm text-purple-light">
              Input auto-refocuses after each check-in for fast gate throughput.
            </p>
          </div>

          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Gate Name</span>
            <input
              type="text"
              value={gateName}
              onChange={(e) => setGateName(e.target.value)}
              className="h-[46px] px-sm rounded-md border border-border-line bg-card-surface text-main-text"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Ticket Code or QR Payload *</span>
            <input
              ref={inputRef}
              autoFocus
              required
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Scan QR or enter live ticket code"
              className="h-[46px] px-sm rounded-md border border-border-line bg-card-surface text-main-text font-price"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition disabled:opacity-60"
          >
            {loading ? 'Verifying...' : 'Verify & Check In Ticket'}
          </button>
        </form>

        <div className="lg:col-span-6 flex flex-col gap-md">
          {result && (
            <div
              role="status"
              className={`rounded-lg p-lg border-2 flex flex-col gap-sm ${
                result.valid
                  ? 'bg-success/10 border-success text-main-text'
                  : result.status === 'QUEUED_OFFLINE'
                    ? 'bg-warning/10 border-warning text-main-text'
                    : 'bg-error/10 border-error text-main-text'
              }`}
            >
              <div className="flex items-center gap-sm">
                <span
                  className={`material-symbols-outlined text-[36px] ${
                    result.valid
                      ? 'text-success'
                      : result.status === 'QUEUED_OFFLINE'
                        ? 'text-warning'
                        : 'text-error'
                  }`}
                  aria-hidden="true"
                >
                  {result.valid ? 'check_circle' : result.status === 'QUEUED_OFFLINE' ? 'cloud_off' : 'cancel'}
                </span>
                <div>
                  <p className="font-label text-label-sm uppercase">{result.status}</p>
                  <h2 className="font-headline text-title-md">{result.message}</h2>
                </div>
              </div>
              {result.ticket && (
                <div className="bg-card-surface rounded-md p-md border border-border-line mt-xs flex flex-col gap-micro">
                  <p className="font-title text-title-md">
                    {result.ticket.holderName} — {result.ticket.tierName}{' '}
                    {result.ticket.seatLabel ? `(${result.ticket.seatLabel})` : ''}
                  </p>
                  <p className="font-body text-label-md text-muted-text">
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

          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <h2 className="font-headline text-title-md text-main-text">
              Recent Gate Scans ({history.length})
            </h2>
            {history.length === 0 ? (
              <p className="font-body text-label-md text-muted-text">
                Scans verified in this session will appear here with gate timestamps.
              </p>
            ) : (
              history.map((h, i) => (
                <div
                  key={`${h.ticket?.ticketCode || i}-${i}`}
                  className="p-xs rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-xs text-label-sm"
                >
                  <div className="min-w-0">
                    <p className="font-label text-main-text truncate">
                      {h.ticket ? `${h.ticket.holderName} (${h.ticket.ticketCode})` : h.message}
                    </p>
                    <p className="text-muted-text tabular-nums">{h.checkedAt || ''}</p>
                  </div>
                  <StatusPill label={h.status} tone={h.valid ? 'success' : 'error'} />
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </OrganizerLayout>
  );
}
