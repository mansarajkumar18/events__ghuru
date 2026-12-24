import { Link } from 'react-router-dom';
import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';
import { formatTimeIst } from '../../../lib/format';

export interface ServiceHealthItem {
  key: string;
  label: string;
  status: 'CONNECTED' | 'DISCONNECTED' | 'CONFIGURED' | 'NOT_CONFIGURED';
  latencyMs: number | null;
  detail: string;
  lastCheckedAt: string;
}

export interface AnomalyAlert {
  id: string;
  severity: 'WARNING' | 'CRITICAL';
  title: string;
  detail: string;
  href: string;
}

export interface HealthReport {
  overall: 'HEALTHY' | 'DEGRADED';
  environment: string;
  uptimeSec: number;
  checkedAt: string;
  services: ServiceHealthItem[];
  webhookSummary: {
    lastReceivedAt: string | null;
    failures24h: number;
  };
  anomalies: AnomalyAlert[];
}

export function SystemHealthSection({
  health,
  loading,
  error,
  onRetry,
}: {
  health: HealthReport | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  return (
    <section className="flex flex-col gap-sm">
      {/* Real System Health Strip */}
      <div className="bg-deep-navy text-card-surface rounded-lg p-md border border-navy-surface flex flex-col gap-sm">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <div className="flex items-center gap-xs">
            <span className="font-headline text-label-lg text-card-surface">
              System &amp; Money Health
            </span>
            {health && (
              <StatusPill
                label={health.overall}
                tone={health.overall === 'HEALTHY' ? 'success' : 'error'}
                surface="dark"
              />
            )}
          </div>
          {health && (
            <span className="font-label text-label-sm text-purple-light tabular-nums">
              Checked {formatTimeIst(health.checkedAt)} • Live Health Probe
            </span>
          )}
        </div>

        {loading && !health ? (
          <div className="h-12 rounded bg-navy-surface animate-pulse" />
        ) : error ? (
          <ErrorRetry message={error} onRetry={onRetry} />
        ) : (
          health && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-xs">
              {health.services.map((svc) => {
                const dot =
                  svc.status === 'CONNECTED' || svc.status === 'CONFIGURED'
                    ? 'bg-success'
                    : svc.status === 'NOT_CONFIGURED'
                      ? 'bg-warning'
                      : 'bg-error';
                const label =
                  svc.status === 'CONNECTED' && svc.latencyMs !== null
                    ? `Connected (${svc.latencyMs} ms)`
                    : svc.status === 'NOT_CONFIGURED'
                      ? 'Not configured'
                      : svc.status === 'CONFIGURED'
                        ? 'Configured'
                        : 'Disconnected';
                return (
                  <div
                    key={svc.key}
                    className="p-xs px-sm rounded-md bg-navy-surface border border-card-surface/10 flex flex-col gap-micro"
                  >
                    <div className="flex items-center justify-between gap-xs">
                      <span className="inline-flex items-center gap-xs font-label text-label-md text-card-surface">
                        <span className={`w-2 h-2 rounded-full ${dot}`} />
                        {svc.label}
                      </span>
                      <span className="font-label text-label-sm text-purple-light tabular-nums">
                        {label}
                      </span>
                    </div>
                    <p className="font-body text-[12px] text-purple-light/80 truncate" title={svc.detail}>
                      {svc.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          )
        )}
      </div>

      {/* Anomaly Alerts (only shown if triggered by real data) */}
      {health && health.anomalies.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
          {health.anomalies.map((alert) => (
            <Link
              key={alert.id}
              to={alert.href}
              className={`p-md rounded-lg border flex items-start justify-between gap-sm ${
                alert.severity === 'CRITICAL'
                  ? 'bg-error/10 border-error/40'
                  : 'bg-warning/10 border-warning/40'
              }`}
            >
              <div>
                <p className="font-headline text-label-lg text-main-text">{alert.title}</p>
                <p className="font-body text-label-md text-muted-text">{alert.detail}</p>
              </div>
              <StatusPill
                label={alert.severity}
                tone={alert.severity === 'CRITICAL' ? 'error' : 'warning'}
              />
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
