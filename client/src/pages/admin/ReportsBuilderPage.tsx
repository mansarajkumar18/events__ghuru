import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch, getApiUrl, getStoredToken } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { StatusPill } from '../../components/ui/StatusPill';

type ReportType =
  | 'bookings'
  | 'payments'
  | 'refunds'
  | 'payouts'
  | 'events'
  | 'organizers'
  | 'users'
  | 'gst_tds_summary';

interface ReportDefinition {
  type: ReportType;
  label: string;
  description: string;
  supportsPdf: boolean;
  columns: Array<{ key: string; label: string; pii?: boolean }>;
}

interface ExportJobRow {
  _id: string;
  jobId: string;
  reportType: string;
  format: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  rowCount: number;
  fileName: string;
  downloadToken: string;
  expiresAt: string;
  errorMessage?: string;
  createdAt: string;
}

interface ScheduledReportRow {
  _id: string;
  name: string;
  reportType: string;
  format: 'csv' | 'xlsx' | 'pdf';
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  hourIst: number;
  recipients: string[];
  enabled: boolean;
  lastRunAt?: string;
  lastStatus: 'NEVER' | 'SUCCESS' | 'FAILED';
  lastError?: string;
  nextRunAt: string;
}

interface SavedViewRow {
  _id: string;
  module: string;
  name: string;
  filters: Record<string, string>;
  columns: string[];
  isShared: boolean;
  createdByEmail: string;
  createdAt: string;
}

export function ReportsBuilderPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = (searchParams.get('tab') as 'builder' | 'jobs' | 'schedules' | 'views') || 'builder';

  const [definitions, setDefinitions] = useState<ReportDefinition[]>([]);
  const [canExport, setCanExport] = useState(false);
  const [canRevealPii, setCanRevealPii] = useState(false);
  const [emailStatus, setEmailStatus] = useState<{ configured: boolean; label: string } | null>(null);

  const [reportType, setReportType] = useState<ReportType>(
    (searchParams.get('reportType') as ReportType) || 'bookings'
  );
  const [range, setRange] = useState(searchParams.get('range') || '30d');
  const [from, setFrom] = useState(searchParams.get('from') || '');
  const [to, setTo] = useState(searchParams.get('to') || '');
  const [city, setCity] = useState(searchParams.get('city') || 'All');
  const [category, setCategory] = useState(searchParams.get('category') || 'All');
  const [organizer, setOrganizer] = useState(searchParams.get('organizer') || '');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || 'All');
  const [selectedCols, setSelectedCols] = useState<string[]>([]);
  const [unmaskPii, setUnmaskPii] = useState(false);
  const [runInBackground, setRunInBackground] = useState(false);

  const [previewData, setPreviewData] = useState<{
    headers: Array<{ key: string; label: string }>;
    rows: Array<Record<string, unknown>>;
    totalRowCount: number;
    totals: Record<string, unknown>;
    piiMasked: boolean;
  } | null>(null);

  const [jobs, setJobs] = useState<ExportJobRow[]>([]);
  const [schedules, setSchedules] = useState<ScheduledReportRow[]>([]);
  const [savedViews, setSavedViews] = useState<SavedViewRow[]>([]);

  const [newSchedName, setNewSchedName] = useState('');
  const [newSchedFreq, setNewSchedFreq] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY'>('DAILY');
  const [newSchedFormat, setNewSchedFormat] = useState<'csv' | 'xlsx' | 'pdf'>('csv');
  const [newSchedHour, setNewSchedHour] = useState('8');
  const [newSchedEmails, setNewSchedEmails] = useState('');

  const [newViewName, setNewViewName] = useState('');
  const [newViewShared, setNewViewShared] = useState(true);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const setTab = (t: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', t);
    setSearchParams(next, { replace: true });
  };

  const currentDef = definitions.find((d) => d.type === reportType);

  const loadMetadata = async () => {
    try {
      const [defsRes, viewsRes] = await Promise.all([
        apiFetch<{
          definitions: ReportDefinition[];
          canExport: boolean;
          canRevealPii: boolean;
          emailProvider: { configured: boolean; label: string };
        }>('/admin/reports/definitions'),
        apiFetch<{ views: SavedViewRow[] }>('/admin/saved-views?module=reports'),
      ]);
      setDefinitions(defsRes.definitions);
      setCanExport(defsRes.canExport);
      setCanRevealPii(defsRes.canRevealPii);
      setEmailStatus(defsRes.emailProvider);
      setSavedViews(viewsRes.views);

      const matched = defsRes.definitions.find((d) => d.type === reportType);
      if (matched && selectedCols.length === 0) {
        setSelectedCols(matched.columns.map((c) => c.key));
      }

      if (defsRes.canExport) {
        const [jobsRes, schedRes] = await Promise.all([
          apiFetch<{ jobs: ExportJobRow[] }>('/admin/reports/jobs'),
          apiFetch<{ schedules: ScheduledReportRow[] }>('/admin/reports/schedules'),
        ]);
        setJobs(jobsRes.jobs);
        setSchedules(schedRes.schedules);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report builder');
    }
  };

  useEffect(() => {
    loadMetadata();
  }, []);

  const handleReportTypeChange = (nextType: ReportType) => {
    setReportType(nextType);
    const matched = definitions.find((d) => d.type === nextType);
    if (matched) setSelectedCols(matched.columns.map((c) => c.key));
    setPreviewData(null);
  };

  const buildFilterObj = () => ({
    range,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(city !== 'All' ? { city } : {}),
    ...(category !== 'All' ? { category } : {}),
    ...(organizer.trim() ? { organizer: organizer.trim() } : {}),
    ...(statusFilter !== 'All' ? { status: statusFilter } : {}),
  });

  const runPreview = async () => {
    setLoading(true);
    setError('');
    setMsg('');
    try {
      const next = new URLSearchParams(searchParams);
      next.set('reportType', reportType);
      next.set('range', range);
      if (city !== 'All') next.set('city', city);
      else next.delete('city');
      setSearchParams(next, { replace: true });

      const res = await apiFetch<typeof previewData>('/admin/reports/preview', {
        method: 'POST',
        body: JSON.stringify({
          reportType,
          filters: buildFilterObj(),
          columns: selectedCols,
          unmaskPii,
        }),
      });
      setPreviewData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async (format: 'csv' | 'xlsx' | 'pdf') => {
    setError('');
    setMsg('');
    try {
      const token = getStoredToken();
      const res = await fetch(getApiUrl('/api/admin/reports/export'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          reportType,
          format,
          filters: buildFilterObj(),
          columns: selectedCols,
          unmaskPii,
          background: runInBackground,
        }),
      });
      if (res.status === 202) {
        const queued = (await res.json()) as { job: ExportJobRow; message?: string };
        setMsg(
          queued.message ||
            `Queued background export ${queued.job.jobId}. Check Export Jobs tab or Admin notifications.`
        );
        await loadMetadata();
        return;
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Export failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `event-ghuru-${reportType}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMsg(`Downloaded ${reportType} as ${format.toUpperCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export error');
    }
  };

  const downloadJobFile = async (job: ExportJobRow) => {
    setError('');
    try {
      const token = getStoredToken();
      const res = await fetch(
        getApiUrl(
          `/api/admin/reports/jobs/${encodeURIComponent(job.jobId)}/download?token=${encodeURIComponent(job.downloadToken)}`
        ),
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = job.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Job download failed');
    }
  };

  const createSchedule = async () => {
    setError('');
    setMsg('');
    try {
      const recipients = newSchedEmails
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch('/admin/reports/schedules', {
        method: 'POST',
        body: JSON.stringify({
          name: newSchedName,
          reportType,
          format: newSchedFormat,
          frequency: newSchedFreq,
          hourIst: Number(newSchedHour) || 8,
          recipients,
          filters: buildFilterObj(),
          columns: selectedCols,
        }),
      });
      setNewSchedName('');
      setNewSchedEmails('');
      setMsg('Scheduled report created.');
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Schedule creation failed');
    }
  };

  const triggerScheduleNow = async (id: string) => {
    setError('');
    setMsg('');
    try {
      const res = await apiFetch<{ ok: boolean; error?: string; mailResult?: { message: string } }>(
        `/admin/reports/schedules/${id}/run`,
        { method: 'POST' }
      );
      setMsg(
        res.ok
          ? 'Scheduled report generated and delivered cleanly.'
          : `Report run recorded failure: ${res.mailResult?.message || res.error || 'Email transport not configured'} (CRITICAL alert logged).`
      );
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Run failed');
    }
  };

  const saveCurrentView = async () => {
    if (!newViewName.trim()) return;
    setError('');
    try {
      await apiFetch('/admin/saved-views', {
        method: 'POST',
        body: JSON.stringify({
          module: 'reports',
          name: newViewName.trim(),
          filters: { reportType, range, city, category, organizer, status: statusFilter },
          columns: selectedCols,
          isShared: newViewShared,
        }),
      });
      setNewViewName('');
      setMsg('Filter preset saved.');
      await loadMetadata();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save view');
    }
  };

  const applyView = (v: SavedViewRow) => {
    if (v.filters.reportType) handleReportTypeChange(v.filters.reportType as ReportType);
    if (v.filters.range) setRange(v.filters.range);
    if (v.filters.city) setCity(v.filters.city);
    if (v.filters.category) setCategory(v.filters.category);
    if (v.filters.organizer !== undefined) setOrganizer(v.filters.organizer);
    if (v.filters.status) setStatusFilter(v.filters.status);
    if (v.columns.length > 0) setSelectedCols(v.columns);
    const next = new URLSearchParams(v.filters);
    next.set('tab', 'builder');
    setSearchParams(next, { replace: true });
    setMsg(`Applied saved view "${v.name}". Click Preview to load live data.`);
  };

  return (
    <AdminLayout>
      <div className="flex flex-wrap items-center justify-between gap-s">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Report Builder &amp; Scheduled Exports
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Custom multi-format exports (CSV, Excel, PDF), background export queue, automated digests, and saved filter views.
          </p>
        </div>
        <Link
          to="/admin/analytics"
          className="px-s py-micro rounded-pill border border-border-line bg-card-surface text-xs font-label hover:bg-page-bg"
        >
          ← Back to Analytics
        </Link>
      </div>

      {error && <ErrorRetry message={error} onRetry={loadMetadata} />}
      {msg && (
        <div className="p-s rounded-md bg-electric-purple/10 border border-electric-purple/30 text-xs text-electric-purple font-semibold">
          {msg}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-xs border-b border-border-line pb-xs">
        {[
          ['builder', 'Report Builder'],
          ['jobs', `Export Jobs (${jobs.length})`],
          ['schedules', `Scheduled Reports (${schedules.length})`],
          ['views', `Saved Views (${savedViews.length})`],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-m py-xs rounded-pill text-xs font-label ${
              activeTab === id
                ? 'bg-deep-navy text-card-surface'
                : 'bg-card-surface border border-border-line text-muted-text'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'builder' && (
        <div className="space-y-md">
          <section className="bg-card-surface border border-border-line rounded-lg p-md space-y-s text-xs">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-s">
              <label className="block">
                <span className="font-semibold text-muted-text block mb-1">Report Dataset</span>
                <select
                  value={reportType}
                  onChange={(e) => handleReportTypeChange(e.target.value as ReportType)}
                  className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                >
                  {definitions.map((d) => (
                    <option key={d.type} value={d.type}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="font-semibold text-muted-text block mb-1">Date Window (IST)</span>
                <select
                  value={range}
                  onChange={(e) => setRange(e.target.value)}
                  className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                >
                  <option value="today">Today</option>
                  <option value="yesterday">Yesterday</option>
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                  <option value="this_month">This month</option>
                  <option value="last_month">Last month</option>
                  <option value="custom">Custom</option>
                </select>
              </label>

              <label className="block">
                <span className="font-semibold text-muted-text block mb-1">City</span>
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="All or Bengaluru"
                  className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                />
              </label>

              <label className="block">
                <span className="font-semibold text-muted-text block mb-1">Status Filter</span>
                <input
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  placeholder="All, CONFIRMED, PAID..."
                  className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                />
              </label>
            </div>

            {range === 'custom' && (
              <div className="flex flex-wrap gap-s">
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="h-9 px-xs rounded border border-border-line bg-page-bg"
                />
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="h-9 px-xs rounded border border-border-line bg-page-bg"
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-s">
              <input
                value={category === 'All' ? '' : category}
                onChange={(e) => setCategory(e.target.value || 'All')}
                placeholder="Filter by Category (optional)"
                className="h-9 px-xs rounded border border-border-line bg-page-bg"
              />
              <input
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                placeholder="Search Organizer Name (optional)"
                className="h-9 px-xs rounded border border-border-line bg-page-bg"
              />
            </div>

            {currentDef && (
              <div>
                <p className="font-semibold text-muted-text mb-1">
                  Columns ({selectedCols.length}/{currentDef.columns.length}) — PII masked by default
                </p>
                <div className="flex flex-wrap gap-xs">
                  {currentDef.columns.map((c) => {
                    const checked = selectedCols.includes(c.key);
                    return (
                      <label
                        key={c.key}
                        className="inline-flex items-center gap-1 px-xs py-1 rounded border border-border-line bg-page-bg cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedCols((prev) =>
                              checked ? prev.filter((k) => k !== c.key) : [...prev, c.key]
                            )
                          }
                        />
                        <span>
                          {c.label} {c.pii ? '(PII)' : ''}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-s pt-xs border-t border-border-line">
              <div className="flex flex-wrap items-center gap-m">
                {canRevealPii && (
                  <label className="inline-flex items-center gap-1 text-error font-semibold">
                    <input
                      type="checkbox"
                      checked={unmaskPii}
                      onChange={(e) => setUnmaskPii(e.target.checked)}
                    />
                    Include Unmasked PII (Audit-Logged)
                  </label>
                )}
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={runInBackground}
                    onChange={(e) => setRunInBackground(e.target.checked)}
                  />
                  Queue as Background Job (24h Expiring Link)
                </label>
              </div>

              <div className="flex flex-wrap gap-xs">
                <button
                  type="button"
                  onClick={runPreview}
                  disabled={!canExport || loading}
                  className="px-m py-xs rounded-md bg-deep-navy text-card-surface font-semibold disabled:opacity-50"
                >
                  {loading ? 'Loading...' : 'Preview Dataset'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('csv')}
                  disabled={!canExport}
                  className="px-m py-xs rounded-md bg-electric-purple text-card-surface font-semibold disabled:opacity-50"
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('xlsx')}
                  disabled={!canExport}
                  className="px-m py-xs rounded-md border border-border-line bg-page-bg font-semibold disabled:opacity-50"
                >
                  Export Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('pdf')}
                  disabled={!canExport}
                  className="px-m py-xs rounded-md border border-border-line bg-page-bg font-semibold disabled:opacity-50"
                >
                  Export PDF Summary
                </button>
              </div>
            </div>
          </section>

          {previewData && (
            <section className="bg-card-surface border border-border-line rounded-lg p-md space-y-s">
              <div className="flex flex-wrap items-center justify-between gap-xs text-xs">
                <h2 className="font-headline text-title-sm text-main-text">
                  Live Preview ({previewData.rows.length} of {previewData.totalRowCount} rows)
                </h2>
                <StatusPill
                  label={previewData.piiMasked ? 'PII Masked' : 'PII Unmasked (Logged)'}
                  tone={previewData.piiMasked ? 'success' : 'warning'}
                />
              </div>
              <div className="flex flex-wrap gap-s p-s rounded bg-page-bg text-xs">
                {Object.entries(previewData.totals).map(([k, v]) => (
                  <div key={k}>
                    <span className="text-muted-text">{k}: </span>
                    <strong className="tabular-nums">{String(v)}</strong>
                  </div>
                ))}
              </div>
              {previewData.rows.length === 0 ? (
                <EmptyState
                  icon="table_rows"
                  title="No matching records"
                  message="Try widening the date range or clearing city/status filters."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border-line text-muted-text">
                      <tr>
                        {previewData.headers.map((h) => (
                          <th key={h.key} className="py-2 pr-3">
                            {h.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {previewData.rows.slice(0, 50).map((r, i) => (
                        <tr key={i} className="border-b border-border-line/50">
                          {previewData.headers.map((h) => (
                            <td key={h.key} className="py-2 pr-3 whitespace-nowrap">
                              {String(r[h.key] ?? '—')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {activeTab === 'jobs' && (
        <section className="bg-card-surface border border-border-line rounded-lg p-md space-y-s text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-sm text-main-text">Background Export Jobs</h2>
            <button
              type="button"
              onClick={loadMetadata}
              className="px-xs py-1 rounded border border-border-line bg-page-bg"
            >
              Refresh
            </button>
          </div>
          {jobs.length === 0 ? (
            <EmptyState
              icon="cloud_download"
              title="No background export jobs"
              message="Queue a background job or export >500 rows to receive expiring download links."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border-line text-muted-text">
                  <tr>
                    <th className="py-2">Job ID</th>
                    <th>Dataset</th>
                    <th>Format</th>
                    <th>Rows</th>
                    <th>Status</th>
                    <th>Expires</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => (
                    <tr key={j._id} className="border-b border-border-line/50">
                      <td className="py-2 font-mono">{j.jobId}</td>
                      <td>{j.reportType}</td>
                      <td className="uppercase">{j.format}</td>
                      <td>{j.rowCount}</td>
                      <td>
                        <StatusPill
                          label={j.status}
                          tone={j.status === 'COMPLETED' ? 'success' : j.status === 'FAILED' ? 'error' : 'warning'}
                        />
                      </td>
                      <td>{formatDateTime(j.expiresAt)}</td>
                      <td>
                        {j.status === 'COMPLETED' ? (
                          <button
                            type="button"
                            onClick={() => downloadJobFile(j)}
                            className="px-xs py-1 rounded bg-electric-purple text-card-surface font-semibold"
                          >
                            Download
                          </button>
                        ) : (
                          <span className="text-muted-text">{j.errorMessage || 'Working...'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === 'schedules' && (
        <div className="space-y-md text-xs">
          {emailStatus && (
            <div className="p-s rounded border border-border-line bg-card-surface flex flex-wrap justify-between items-center gap-xs">
              <span>
                <strong>Email Delivery Status:</strong> {emailStatus.label}
              </span>
              <StatusPill
                label={emailStatus.configured ? 'Configured' : 'Not Configured'}
                tone={emailStatus.configured ? 'success' : 'warning'}
              />
            </div>
          )}

          <section className="bg-card-surface border border-border-line rounded-lg p-md space-y-s">
            <h2 className="font-headline text-title-sm text-main-text">Create Scheduled Digest</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-s">
              <input
                value={newSchedName}
                onChange={(e) => setNewSchedName(e.target.value)}
                placeholder="Schedule Name (e.g. Daily Finance Digest)"
                className="h-9 px-xs rounded border border-border-line bg-page-bg"
              />
              <select
                value={newSchedFreq}
                onChange={(e) => setNewSchedFreq(e.target.value as 'DAILY' | 'WEEKLY' | 'MONTHLY')}
                className="h-9 px-xs rounded border border-border-line bg-page-bg"
              >
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
              </select>
              <select
                value={newSchedFormat}
                onChange={(e) => setNewSchedFormat(e.target.value as 'csv' | 'xlsx' | 'pdf')}
                className="h-9 px-xs rounded border border-border-line bg-page-bg"
              >
                <option value="csv">CSV</option>
                <option value="xlsx">Excel (.xlsx)</option>
                <option value="pdf">PDF Summary</option>
              </select>
              <input
                type="number"
                min={0}
                max={23}
                value={newSchedHour}
                onChange={(e) => setNewSchedHour(e.target.value)}
                placeholder="IST Hour (0-23)"
                className="h-9 px-xs rounded border border-border-line bg-page-bg"
              />
            </div>
            <div className="flex flex-wrap gap-s items-center">
              <input
                value={newSchedEmails}
                onChange={(e) => setNewSchedEmails(e.target.value)}
                placeholder="Admin recipient emails (comma-separated)"
                className="flex-1 min-w-[220px] h-9 px-xs rounded border border-border-line bg-page-bg"
              />
              <button
                type="button"
                onClick={createSchedule}
                disabled={!canExport}
                className="h-9 px-m rounded-md bg-deep-navy text-card-surface font-semibold disabled:opacity-50"
              >
                Add Schedule ({reportType})
              </button>
            </div>
          </section>

          <section className="bg-card-surface border border-border-line rounded-lg p-md space-y-s">
            <h2 className="font-headline text-title-sm text-main-text">Configured Schedules</h2>
            {schedules.length === 0 ? (
              <EmptyState
                icon="schedule_send"
                title="No scheduled reports configured"
                message="Create a daily, weekly, or monthly schedule above."
              />
            ) : (
              schedules.map((s) => (
                <div
                  key={s._id}
                  className="p-s rounded bg-page-bg border border-border-line flex flex-wrap justify-between items-center gap-s"
                >
                  <div>
                    <p className="font-semibold text-main-text">
                      {s.name} ({s.reportType} · {s.frequency} · {s.format.toUpperCase()})
                    </p>
                    <p className="text-muted-text">
                      To: {s.recipients.join(', ')} · Next run: {formatDateTime(s.nextRunAt)}
                    </p>
                    {s.lastError && <p className="text-error">Last error: {s.lastError}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-xs">
                    <StatusPill
                      label={s.lastStatus}
                      tone={s.lastStatus === 'SUCCESS' ? 'success' : s.lastStatus === 'FAILED' ? 'error' : 'neutral'}
                    />
                    <button
                      type="button"
                      onClick={() => triggerScheduleNow(s._id)}
                      className="px-xs py-1 rounded bg-electric-purple text-card-surface font-semibold"
                    >
                      Run Now
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        apiFetch(`/admin/reports/schedules/${s._id}/toggle`, { method: 'PATCH' }).then(
                          loadMetadata
                        )
                      }
                      className="px-xs py-1 rounded border border-border-line bg-card-surface"
                    >
                      {s.enabled ? 'Pause' : 'Resume'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {activeTab === 'views' && (
        <section className="bg-card-surface border border-border-line rounded-lg p-md space-y-s text-xs">
          <h2 className="font-headline text-title-sm text-main-text">Saved Filter Views &amp; Shareable Links</h2>
          <div className="flex flex-wrap gap-s items-center">
            <input
              value={newViewName}
              onChange={(e) => setNewViewName(e.target.value)}
              placeholder="Preset Name (e.g. Monthly GST Summary)"
              className="flex-1 min-w-[200px] h-9 px-xs rounded border border-border-line bg-page-bg"
            />
            <label className="inline-flex items-center gap-1">
              <input
                type="checkbox"
                checked={newViewShared}
                onChange={(e) => setNewViewShared(e.target.checked)}
              />
              Share with team
            </label>
            <button
              type="button"
              onClick={saveCurrentView}
              className="h-9 px-m rounded-md bg-deep-navy text-card-surface font-semibold"
            >
              Save Current View
            </button>
          </div>
          {savedViews.length === 0 ? (
            <EmptyState
              icon="bookmarks"
              title="No saved views yet"
              message="Configure your filters in the Report Builder tab and save presets here."
            />
          ) : (
            <div className="space-y-xs">
              {savedViews.map((v) => (
                <div
                  key={v._id}
                  className="p-s rounded bg-page-bg border border-border-line flex flex-wrap justify-between items-center gap-s"
                >
                  <div>
                    <p className="font-semibold text-main-text">{v.name}</p>
                    <p className="text-muted-text">
                      By {v.createdByEmail} · {v.isShared ? 'Team Shared' : 'Private'} · Filters:{' '}
                      {JSON.stringify(v.filters)}
                    </p>
                  </div>
                  <div className="flex gap-xs">
                    <button
                      type="button"
                      onClick={() => applyView(v)}
                      className="px-xs py-1 rounded bg-electric-purple text-card-surface font-semibold"
                    >
                      Apply Preset
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        navigator.clipboard?.writeText(
                          `${window.location.origin}/admin/reports?${new URLSearchParams(v.filters).toString()}`
                        )
                      }
                      className="px-xs py-1 rounded border border-border-line bg-card-surface"
                    >
                      Copy URL
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        apiFetch(`/admin/saved-views/${v._id}`, { method: 'DELETE' }).then(loadMetadata)
                      }
                      className="px-xs py-1 rounded border border-error/40 text-error"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </AdminLayout>
  );
}
