import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminLayout } from '../../components/layout/AdminLayout';
import { apiFetch, getApiUrl, getStoredToken } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';
import { EmptyState, ErrorRetry } from '../../components/ui/StateViews';
import { useAuth } from '../../context/AuthContext';

interface ProfileData {
  profile: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    avatarUrl: string | null;
    adminSubRole: string | null;
    adminPermissions: string[];
    adminNotifPrefs: { emailCritical?: boolean; whatsappCritical?: boolean; digestFrequency?: string };
    twoFactorEnabled: boolean;
    totpEnrolled: boolean;
    recoveryCodesRemaining: number;
  };
  sessions: Array<{
    id: string;
    deviceLabel: string;
    ipAddress: string | null;
    locationHint: string;
    lastSeenAt: string;
    revokedAt: string | null;
    current: boolean;
  }>;
}

interface AdminsPayload {
  admins: Array<{
    id: string;
    name: string;
    email: string;
    status: string;
    adminSubRole: string | null;
    adminPermissions: string[];
    twoFactorEnabled: boolean;
    totpEnrolled: boolean;
  }>;
  invites: Array<{ id: string; email: string; name: string; adminSubRole: string; expiresAt: string }>;
  rolePresets: Record<string, string[]>;
  allPermissions: string[];
}

interface AuditLogRow {
  id: string;
  actorEmail: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  beforeJson: unknown;
  afterJson: unknown;
  reason: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

interface LoginActivityResp {
  generatedAt: string;
  sessions: Array<{
    id: string;
    userId: string;
    userName: string;
    userEmailMasked: string;
    userRole: string;
    deviceLabel: string;
    ipAddress: string;
    lastSeenAt: string;
    revokedAt: string | null;
  }>;
  authLogs: Array<{
    id: string;
    actorEmailMasked: string;
    actorName: string;
    actorRole: string;
    action: string;
    targetType: string;
    reason: string | null;
    ipAddress: string | null;
    createdAt: string;
  }>;
  suspiciousFlags: Array<{
    id: string;
    severity: 'HIGH' | 'MEDIUM';
    type: string;
    summary: string;
    detectedAt: string;
  }>;
}

interface HealthDetailsResp {
  overall: string;
  environment: string;
  uptimeSec: number;
  checkedAt: string;
  services: Array<{
    key: string;
    label: string;
    status: 'CONNECTED' | 'DISCONNECTED' | 'CONFIGURED' | 'NOT_CONFIGURED';
    latencyMs: number | null;
    detail: string;
  }>;
  anomalies: Array<{ id: string; severity: string; title: string; detail: string; href: string }>;
  history: Array<{ _id: string; overall: string; anomaliesCount: number; createdAt: string }>;
  incidents: Array<{ id: string; serviceKey: string; severity: string; title: string; status: string; startedAt: string }>;
  securityConfig?: {
    ipAllowlistEnabled?: boolean;
    superAdminIpAllowlist?: string[];
    adminSessionTimeoutHours?: number;
    alertThresholds?: {
      paymentFailRateWarnPct?: number;
      paymentFailRateCritPct?: number;
      refundSpikeWarnPct?: number;
      webhookSilentHours?: number;
    };
  } | null;
}

export function AdminSecurityAuditPage() {
  const { user, refreshUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab =
    (searchParams.get('tab') as
      | 'profile'
      | 'admins'
      | 'audit'
      | 'activity'
      | 'notifications'
      | 'health') || 'profile';

  const perms = user?.permissions || [];
  const hasPerm = (p: string) => user?.adminSubRole === 'SUPER_ADMIN' || perms.includes('*') || perms.includes(p);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Profile & TOTP
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [pName, setPName] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  // Admin Management
  const [adminsData, setAdminsData] = useState<AdminsPayload | null>(null);
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRole, setInvRole] = useState('SUPPORT');
  const [invReason, setInvReason] = useState('');
  const [createdInviteToken, setCreatedInviteToken] = useState('');
  const [adminActionReason, setAdminActionReason] = useState('');

  // Audit Logs
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditQ, setAuditQ] = useState('');
  const [auditModule, setAuditModule] = useState('ALL');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  // Notifications & Health
  const [notifs, setNotifs] = useState<{
    notifications: Array<{ _id: string; title: string; message: string; link: string; read: boolean; createdAt: string }>;
    anomalies: Array<{ id: string; severity: string; title: string; detail: string; href: string }>;
  } | null>(null);
  const [health, setHealth] = useState<HealthDetailsResp | null>(null);
  const [loginActivity, setLoginActivity] = useState<LoginActivityResp | null>(null);
  const [warnFailPct, setWarnFailPct] = useState(15);
  const [critFailPct, setCritFailPct] = useState(30);
  const [refundWarnPct, setRefundWarnPct] = useState(10);
  const [ipAllowlistEnabled, setIpAllowlistEnabled] = useState(false);
  const [ipAllowlistText, setIpAllowlistText] = useState('');
  const [rulesReason, setRulesReason] = useState('');

  const setTab = (t: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', t);
    setSearchParams(next, { replace: true });
  };

  const loadTab = async () => {
    setLoading(true);
    setError('');
    try {
      if (tab === 'profile') {
        const res = await apiFetch<ProfileData>('/admin/profile');
        setProfileData(res);
        setPName(res.profile.name);
        setPPhone(res.profile.phone || '');
      } else if (tab === 'admins') {
        const res = await apiFetch<AdminsPayload>('/admin/admins');
        setAdminsData(res);
      } else if (tab === 'audit') {
        const qs = new URLSearchParams();
        if (auditQ) qs.set('q', auditQ);
        if (auditModule !== 'ALL') qs.set('targetType', auditModule);
        const res = await apiFetch<{ logs: AuditLogRow[]; total: number }>(
          `/admin/audit-logs?${qs.toString()}`
        );
        setAuditLogs(res.logs);
        setAuditTotal(res.total);
      } else if (tab === 'notifications') {
        const [nRes, hRes] = await Promise.all([
          apiFetch<NonNullable<typeof notifs>>('/admin/notifications'),
          apiFetch<HealthDetailsResp>('/admin/health/details'),
        ]);
        setNotifs(nRes);
        setHealth(hRes);
        setWarnFailPct(hRes.securityConfig?.alertThresholds?.paymentFailRateWarnPct ?? 15);
        setCritFailPct(hRes.securityConfig?.alertThresholds?.paymentFailRateCritPct ?? 30);
        setRefundWarnPct(hRes.securityConfig?.alertThresholds?.refundSpikeWarnPct ?? 10);
        setIpAllowlistEnabled(Boolean(hRes.securityConfig?.ipAllowlistEnabled));
        setIpAllowlistText((hRes.securityConfig?.superAdminIpAllowlist || []).join(', '));
      } else if (tab === 'health') {
        const hRes = await apiFetch<HealthDetailsResp>('/admin/health/details');
        setHealth(hRes);
      } else if (tab === 'activity') {
        const actRes = await apiFetch<LoginActivityResp>('/admin/security/login-activity');
        setLoginActivity(actRes);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load security data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTab();
  }, [tab, auditQ, auditModule]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiFetch('/admin/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name: pName, phone: pPhone }),
      });
      await refreshUser();
      setFeedback('Profile updated.');
      loadTab();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiFetch('/admin/profile/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPw, newPassword: newPw }),
      });
      setCurPw('');
      setNewPw('');
      setFeedback('Password updated cleanly.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Password change failed');
    }
  };

  const handleTotpSetup = async () => {
    const res = await apiFetch<{ secret: string; otpauthUrl: string }>('/admin/profile/totp/setup', {
      method: 'POST',
    });
    setTotpSetup(res);
  };

  const handleTotpVerify = async () => {
    if (!totpSetup) return;
    setFeedback('');
    try {
      const res = await apiFetch<{ recoveryCodes: string[] }>('/admin/profile/totp/verify', {
        method: 'POST',
        body: JSON.stringify({ secret: totpSetup.secret, totpCode: totpVerifyCode }),
      });
      setRecoveryCodes(res.recoveryCodes);
      setTotpSetup(null);
      setTotpVerifyCode('');
      setFeedback('TOTP 2FA enabled! Store your single-use recovery codes securely.');
      loadTab();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'TOTP verification failed');
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      const res = await apiFetch<{ inviteToken: string }>('/admin/admins/invite', {
        method: 'POST',
        body: JSON.stringify({
          email: invEmail,
          name: invName,
          adminSubRole: invRole,
          reason: invReason,
        }),
      });
      setCreatedInviteToken(res.inviteToken);
      setInvEmail('');
      setInvName('');
      setInvReason('');
      loadTab();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Invite failed');
    }
  };

  const handleExportAudit = async () => {
    const token = getStoredToken();
    const res = await fetch(getApiUrl('/api/admin/audit-logs/export'), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'event-ghuru-audit-logs.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSaveAlertRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiFetch('/admin/security/alert-rules', {
        method: 'PATCH',
        body: JSON.stringify({
          alertThresholds: {
            paymentFailRateWarnPct: warnFailPct,
            paymentFailRateCritPct: critFailPct,
            refundSpikeWarnPct: refundWarnPct,
          },
          ipAllowlistEnabled,
          superAdminIpAllowlist: ipAllowlistText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          reason: rulesReason,
        }),
      });
      setRulesReason('');
      setFeedback('Security & alert threshold rules updated and audit-logged.');
      loadTab();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save rules');
    }
  };

  return (
    <AdminLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">
          Admin Security, Audit &amp; Operations Centre
        </h1>
        <p className="font-body text-body-md text-muted-text">
          TOTP 2FA, active sessions, RBAC roles, immutable audit trail, alerts, and live system health.
        </p>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-xs border-b border-border-line pb-xs">
        {(
          [
            ['profile', 'Profile & 2FA', true],
            ['admins', 'Admins & RBAC', hasPerm('MANAGE_ADMINS')],
            ['audit', 'Immutable Audit Trail', hasPerm('VIEW_AUDIT_LOGS')],
            ['activity', 'Login Activity & Alerts', hasPerm('VIEW_AUDIT_LOGS')],
            ['notifications', 'Notification Centre', hasPerm('VIEW_DASHBOARD')],
            ['health', 'System Health', hasPerm('VIEW_DASHBOARD')],
          ] as const
        )
          .filter(([, , allowed]) => allowed)
          .map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-m py-micro rounded-pill font-label text-label-sm ${
                tab === key
                  ? 'bg-electric-purple text-white'
                  : 'bg-card-surface border border-border-line text-muted-text'
              }`}
            >
              {label}
            </button>
          ))}
      </div>

      {feedback && (
        <div className="p-s rounded-lg bg-purple-light text-electric-purple text-xs font-medium">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="h-48 bg-card-surface border border-border-line rounded-lg animate-pulse" />
      ) : error ? (
        <ErrorRetry message={error} onRetry={loadTab} />
      ) : (
        <>
          {tab === 'profile' && profileData && (
            <div className="space-y-m text-xs">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-m">
                <form
                  onSubmit={handleSaveProfile}
                  className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s"
                >
                  <h2 className="font-heading text-sm">
                    Admin Profile ({profileData.profile.adminSubRole || 'ADMIN'})
                  </h2>
                  <input
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <input
                    value={pPhone}
                    onChange={(e) => setPPhone(e.target.value)}
                    placeholder="Contact Phone"
                    className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <button
                    type="submit"
                    className="px-m py-micro rounded-pill bg-electric-purple text-white font-label"
                  >
                    Save Profile
                  </button>
                </form>

                <form
                  onSubmit={handleChangePassword}
                  className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s"
                >
                  <h2 className="font-heading text-sm">Change Password</h2>
                  <input
                    type="password"
                    value={curPw}
                    onChange={(e) => setCurPw(e.target.value)}
                    placeholder="Current password"
                    className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <input
                    type="password"
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    placeholder="New password (min 8 chars)"
                    className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <button
                    type="submit"
                    className="px-m py-micro rounded-pill bg-deep-navy text-white font-label"
                  >
                    Update Password
                  </button>
                </form>
              </div>

              {/* TOTP 2FA */}
              <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s">
                <div className="flex flex-wrap justify-between items-center gap-xs">
                  <div>
                    <h2 className="font-heading text-sm">Authenticator App (TOTP 2FA)</h2>
                    <p className="text-muted-text">
                      Status:{' '}
                      {profileData.profile.totpEnrolled
                        ? `Enrolled (${profileData.profile.recoveryCodesRemaining} recovery codes left)`
                        : 'Using migration fallback — enroll Authenticator App now'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleTotpSetup}
                    className="px-m py-micro rounded-pill bg-electric-purple text-white font-label"
                  >
                    {profileData.profile.totpEnrolled ? 'Rotate TOTP Secret' : 'Setup Authenticator App'}
                  </button>
                </div>

                {totpSetup && (
                  <div className="p-s rounded bg-page-bg border border-border-line space-y-xs">
                    <p>
                      Base32 Secret Key: <code className="font-bold">{totpSetup.secret}</code>
                    </p>
                    <p className="break-all text-muted-text">URI: {totpSetup.otpauthUrl}</p>
                    <div className="flex gap-xs">
                      <input
                        value={totpVerifyCode}
                        onChange={(e) => setTotpVerifyCode(e.target.value)}
                        placeholder="Enter 6-digit code from Authenticator..."
                        className="h-9 px-xs rounded border border-border-line bg-white"
                      />
                      <button
                        type="button"
                        onClick={handleTotpVerify}
                        className="px-m py-micro rounded-pill bg-success text-white font-label"
                      >
                        Verify &amp; Activate
                      </button>
                    </div>
                  </div>
                )}

                {recoveryCodes.length > 0 && (
                  <div className="p-s rounded bg-warning/15 border border-warning/40 space-y-micro">
                    <strong>Save these one-time recovery codes (shown only once):</strong>
                    <div className="flex flex-wrap gap-xs font-mono">
                      {recoveryCodes.map((c) => (
                        <code key={c} className="px-xs py-micro bg-white rounded border">
                          {c}
                        </code>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Active Sessions */}
              <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s">
                <div className="flex justify-between items-center">
                  <h2 className="font-heading text-sm">Active Sessions ({profileData.sessions.length})</h2>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch('/admin/profile/logout-all', { method: 'POST' });
                      setFeedback('All devices signed out.');
                      loadTab();
                    }}
                    className="px-s py-micro rounded-pill border border-error text-error font-label"
                  >
                    Log Out All Devices
                  </button>
                </div>
                {profileData.sessions.map((s) => (
                  <div
                    key={s.id}
                    className="p-s rounded bg-page-bg border border-border-line flex flex-wrap justify-between items-center gap-xs"
                  >
                    <div>
                      <strong>{s.deviceLabel}</strong> {s.current && '(Current)'} • {s.ipAddress || '—'} (
                      {s.locationHint}) • Last seen {formatDateTime(s.lastSeenAt)}
                    </div>
                    {s.revokedAt ? (
                      <StatusPill label="Revoked" tone="neutral" />
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/admin/profile/sessions/${s.id}/revoke`, { method: 'POST' });
                          loadTab();
                        }}
                        className="px-xs py-micro rounded border border-border-line bg-white"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </section>
            </div>
          )}

          {tab === 'admins' && adminsData && (
            <div className="space-y-m text-xs">
              <form
                onSubmit={handleInvite}
                className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s"
              >
                <h2 className="font-heading text-sm">Invite New Admin (48h Expiring Invite)</h2>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-xs">
                  <input
                    required
                    value={invName}
                    onChange={(e) => setInvName(e.target.value)}
                    placeholder="Full Name"
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <input
                    required
                    type="email"
                    value={invEmail}
                    onChange={(e) => setInvEmail(e.target.value)}
                    placeholder="Work Email"
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <select
                    value={invRole}
                    onChange={(e) => setInvRole(e.target.value)}
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  >
                    {Object.keys(adminsData.rolePresets).map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    value={invReason}
                    onChange={(e) => setInvReason(e.target.value)}
                    placeholder="Reason for invite"
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                </div>
                <button
                  type="submit"
                  className="px-m py-micro rounded-pill bg-electric-purple text-white font-label"
                >
                  Generate Expiring Invite
                </button>
                {createdInviteToken && (
                  <p className="p-xs rounded bg-success/15">
                    Invite token (share securely): <code>{createdInviteToken}</code>
                  </p>
                )}
              </form>

              <section className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s">
                <div className="flex flex-wrap justify-between gap-xs">
                  <h2 className="font-heading text-sm">Admin Team ({adminsData.admins.length})</h2>
                  <input
                    value={adminActionReason}
                    onChange={(e) => setAdminActionReason(e.target.value)}
                    placeholder="Reason before modifying role / status / 2FA reset..."
                    className="h-8 px-xs rounded border border-border-line bg-page-bg min-w-[260px]"
                  />
                </div>
                {adminsData.admins.map((adm) => (
                  <div
                    key={adm.id}
                    className="p-s rounded bg-page-bg border border-border-line flex flex-wrap justify-between items-center gap-xs"
                  >
                    <div>
                      <strong>{adm.name}</strong> ({adm.email}) •{' '}
                      <StatusPill label={adm.adminSubRole || 'CUSTOM'} tone="purple" />{' '}
                      <StatusPill
                        label={adm.status}
                        tone={adm.status === 'ACTIVE' ? 'success' : 'error'}
                      />
                    </div>
                    <div className="flex gap-xs flex-wrap">
                      <select
                        value={adm.adminSubRole || 'SUPPORT'}
                        onChange={async (e) => {
                          if (!adminActionReason.trim()) {
                            setFeedback('Enter an audit reason above first.');
                            return;
                          }
                          await apiFetch(`/admin/admins/${adm.id}/role`, {
                            method: 'PATCH',
                            body: JSON.stringify({
                              adminSubRole: e.target.value,
                              reason: adminActionReason.trim(),
                            }),
                          });
                          loadTab();
                        }}
                        className="h-8 px-xs rounded border border-border-line bg-white"
                      >
                        {Object.keys(adminsData.rolePresets).map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      {user?.adminSubRole === 'SUPER_ADMIN' && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!adminActionReason.trim()) {
                              setFeedback('Enter an audit reason above first.');
                              return;
                            }
                            await apiFetch(`/admin/admins/${adm.id}/reset-2fa`, {
                              method: 'POST',
                              body: JSON.stringify({ reason: adminActionReason.trim() }),
                            });
                            setFeedback(`Reset 2FA for ${adm.email}.`);
                            loadTab();
                          }}
                          className="px-xs py-micro rounded border border-border-line bg-white"
                        >
                          Reset 2FA
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </section>
            </div>
          )}

          {tab === 'activity' && loginActivity && (
            <div className="space-y-md">
              <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
                <h2 className="font-headline text-title-md text-main-text">
                  Suspicious Activity Flags ({loginActivity.suspiciousFlags.length})
                </h2>
                {loginActivity.suspiciousFlags.length === 0 ? (
                  <p className="font-body text-body-sm text-success">
                    No multi-IP session bursts or repeated failed logins detected in recent logs.
                  </p>
                ) : (
                  loginActivity.suspiciousFlags.map((flag) => (
                    <div
                      key={flag.id}
                      className="p-sm rounded-md bg-page-bg border border-border-line flex flex-wrap items-center justify-between gap-xs"
                    >
                      <div>
                        <p className="font-label text-label-md text-main-text">{flag.summary}</p>
                        <p className="font-body text-label-sm text-muted-text">
                          {flag.type} · {formatDateTime(flag.detectedAt)}
                        </p>
                      </div>
                      <StatusPill
                        label={flag.severity}
                        tone={flag.severity === 'HIGH' ? 'error' : 'warning'}
                      />
                    </div>
                  ))
                )}
              </section>

              <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm overflow-x-auto">
                <h2 className="font-headline text-title-md text-main-text">
                  Recent User Sessions ({loginActivity.sessions.length})
                </h2>
                {loginActivity.sessions.length === 0 ? (
                  <p className="font-body text-body-sm text-muted-text">No sessions recorded yet.</p>
                ) : (
                  <table className="w-full text-left border-collapse text-label-sm">
                    <thead>
                      <tr className="border-b border-border-line text-muted-text">
                        <th className="py-xs pr-sm">User</th>
                        <th className="py-xs pr-sm">Role</th>
                        <th className="py-xs pr-sm">Device</th>
                        <th className="py-xs pr-sm">IP</th>
                        <th className="py-xs pr-sm">Last Seen</th>
                        <th className="py-xs">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loginActivity.sessions.map((s) => (
                        <tr key={s.id} className="border-b border-border-line/60">
                          <td className="py-xs pr-sm">
                            <span className="font-label text-main-text block">{s.userName}</span>
                            <span className="text-muted-text">{s.userEmailMasked}</span>
                          </td>
                          <td className="py-xs pr-sm">{s.userRole}</td>
                          <td className="py-xs pr-sm">{s.deviceLabel}</td>
                          <td className="py-xs pr-sm tabular-nums">{s.ipAddress}</td>
                          <td className="py-xs pr-sm tabular-nums">{formatDateTime(s.lastSeenAt)}</td>
                          <td className="py-xs">
                            <StatusPill
                              label={s.revokedAt ? 'Revoked' : 'Active'}
                              tone={s.revokedAt ? 'neutral' : 'success'}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
                <h2 className="font-headline text-title-md text-main-text">
                  Recent Auth &amp; Security Events ({loginActivity.authLogs.length})
                </h2>
                {loginActivity.authLogs.length === 0 ? (
                  <p className="font-body text-body-sm text-muted-text">No auth audit entries recorded yet.</p>
                ) : (
                  loginActivity.authLogs.map((l) => (
                    <div
                      key={l.id}
                      className="p-sm rounded-md bg-page-bg border border-border-line flex flex-wrap items-center justify-between gap-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-label text-label-md text-main-text">
                          {l.action} — {l.actorName} ({l.actorEmailMasked})
                        </p>
                        <p className="font-body text-label-sm text-muted-text">
                          {l.actorRole} · IP {l.ipAddress || 'unknown'} · {formatDateTime(l.createdAt)}
                        </p>
                      </div>
                      <StatusPill label={l.targetType} tone="neutral" />
                    </div>
                  ))
                )}
              </section>
            </div>
          )}

          {tab === 'audit' && (
            <div className="space-y-m text-xs">
              <div className="bg-card-surface border border-border-line rounded-lg p-md flex flex-wrap justify-between items-center gap-s">
                <div className="flex flex-wrap gap-xs flex-1">
                  <input
                    value={auditQ}
                    onChange={(e) => setAuditQ(e.target.value)}
                    placeholder="Search actor, action, target ID, reason..."
                    className="h-9 px-xs rounded border border-border-line bg-page-bg min-w-[220px] flex-1"
                  />
                  <select
                    value={auditModule}
                    onChange={(e) => setAuditModule(e.target.value)}
                    className="h-9 px-xs rounded border border-border-line bg-page-bg"
                  >
                    <option value="ALL">All Modules</option>
                    <option value="EVENT">Events</option>
                    <option value="USER">Users</option>
                    <option value="ORGANIZER">Organizers &amp; KYC</option>
                    <option value="PAYMENT">Payments</option>
                    <option value="REFUND">Refunds</option>
                    <option value="MODERATION_REPORT">Moderation</option>
                    <option value="SETTINGS">Settings</option>
                    <option value="ADMIN_USER">Admin Security</option>
                  </select>
                </div>
                {hasPerm('EXPORT_REPORTS') && (
                  <button
                    type="button"
                    onClick={handleExportAudit}
                    className="px-s py-micro rounded-pill border border-border-line bg-white font-label"
                  >
                    Export Audit CSV
                  </button>
                )}
              </div>

              <p className="text-muted-text">
                Showing {auditLogs.length} of {auditTotal} immutable records (append-only; editing or deletion blocked for all roles).
              </p>

              {auditLogs.length === 0 ? (
                <EmptyState title="No audit logs matched" message="Try broadening your search filters." />
              ) : (
                <div className="bg-card-surface border border-border-line rounded-lg divide-y divide-border-line">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="p-s space-y-micro">
                      <div className="flex flex-wrap justify-between items-center gap-xs">
                        <div>
                          <strong className="text-electric-purple">{log.action}</strong> on{' '}
                          <span>{log.targetType}</span>{' '}
                          {log.targetId && <code>{log.targetId}</code>} • by{' '}
                          <strong>{log.actorName}</strong> ({log.actorEmail})
                        </div>
                        <div className="flex items-center gap-xs">
                          <span className="text-muted-text">{formatDateTime(log.createdAt)}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedAuditId((cur) => (cur === log.id ? null : log.id))
                            }
                            className="text-electric-purple underline"
                          >
                            {expandedAuditId === log.id ? 'Hide Diff' : 'View Diff'}
                          </button>
                        </div>
                      </div>
                      {log.reason && <p className="text-muted-text">Reason: {log.reason}</p>}
                      {expandedAuditId === log.id && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs pt-xs">
                          <pre className="p-xs rounded bg-page-bg overflow-x-auto">
                            BEFORE: {JSON.stringify(log.beforeJson, null, 2)}
                          </pre>
                          <pre className="p-xs rounded bg-page-bg overflow-x-auto">
                            AFTER: {JSON.stringify(log.afterJson, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'notifications' && notifs && (
            <div className="space-y-m text-xs">
              <div className="flex justify-between items-center">
                <h2 className="font-heading text-sm">
                  Alerts &amp; Notification Inbox ({notifs.anomalies.length} critical/warnings)
                </h2>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch('/admin/notifications/mark-all-read', { method: 'PATCH' });
                    loadTab();
                  }}
                  className="px-s py-micro rounded-pill border border-border-line bg-white"
                >
                  Mark All Read
                </button>
              </div>

              {notifs.anomalies.map((a) => (
                <div
                  key={a.id}
                  className="p-s rounded-lg bg-error/10 border border-error/30 flex justify-between items-center"
                >
                  <div>
                    <StatusPill label={a.severity} tone="error" />{' '}
                    <strong className="ml-xs">{a.title}</strong>
                    <p className="text-muted-text mt-micro">{a.detail}</p>
                  </div>
                  <Link to={a.href} className="text-electric-purple underline font-semibold">
                    Investigate →
                  </Link>
                </div>
              ))}

              <div className="bg-card-surface border border-border-line rounded-lg divide-y divide-border-line">
                {notifs.notifications.map((n) => (
                  <div key={n._id} className="p-s flex justify-between items-center gap-xs">
                    <div>
                      <strong>{n.title}</strong> {!n.read && <StatusPill label="NEW" tone="purple" />}
                      <p className="text-muted-text">{n.message}</p>
                    </div>
                    <Link to={n.link || '/admin/dashboard'} className="text-electric-purple underline">
                      Open
                    </Link>
                  </div>
                ))}
              </div>

              {hasPerm('HIGH_IMPACT_SETTINGS') && (
                <form
                  onSubmit={handleSaveAlertRules}
                  className="bg-card-surface border border-border-line rounded-lg p-lg space-y-s"
                >
                  <h3 className="font-heading text-sm">Configurable Anomaly Thresholds &amp; IP Allowlist</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-xs">
                    <label>
                      Payment Fail Warn %
                      <input
                        type="number"
                        value={warnFailPct}
                        onChange={(e) => setWarnFailPct(Number(e.target.value))}
                        className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                      />
                    </label>
                    <label>
                      Payment Fail Crit %
                      <input
                        type="number"
                        value={critFailPct}
                        onChange={(e) => setCritFailPct(Number(e.target.value))}
                        className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                      />
                    </label>
                    <label>
                      Refund Spike Warn %
                      <input
                        type="number"
                        value={refundWarnPct}
                        onChange={(e) => setRefundWarnPct(Number(e.target.value))}
                        className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                      />
                    </label>
                  </div>
                  <label className="flex items-center gap-xs">
                    <input
                      type="checkbox"
                      checked={ipAllowlistEnabled}
                      onChange={(e) => setIpAllowlistEnabled(e.target.checked)}
                    />
                    Enforce Super Admin IP Allowlist (comma-separated IPs below)
                  </label>
                  <input
                    value={ipAllowlistText}
                    onChange={(e) => setIpAllowlistText(e.target.value)}
                    placeholder="e.g. 127.0.0.1, 103.42.11.8"
                    className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <input
                    required
                    value={rulesReason}
                    onChange={(e) => setRulesReason(e.target.value)}
                    placeholder="Audit reason..."
                    className="w-full h-9 px-xs rounded border border-border-line bg-page-bg"
                  />
                  <button
                    type="submit"
                    className="px-m py-micro rounded-pill bg-deep-navy text-white font-label"
                  >
                    Save Security &amp; Alert Rules
                  </button>
                </form>
              )}
            </div>
          )}

          {tab === 'health' && health && (
            <div className="space-y-m text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-s">
                {health.services.map((s) => (
                  <div key={s.key} className="bg-card-surface border border-border-line rounded-lg p-md space-y-micro">
                    <div className="flex justify-between items-center">
                      <strong className="text-sm">{s.label}</strong>
                      <StatusPill
                        label={s.status}
                        tone={
                          s.status === 'CONNECTED' || s.status === 'CONFIGURED'
                            ? 'success'
                            : s.status === 'NOT_CONFIGURED'
                              ? 'neutral'
                              : 'error'
                        }
                      />
                    </div>
                    <p className="text-muted-text">{s.detail}</p>
                  </div>
                ))}
              </div>

              <div className="bg-card-surface border border-border-line rounded-lg p-md space-y-xs">
                <h3 className="font-heading text-sm">Health Status History ({health.history.length})</h3>
                {health.history.length === 0 ? (
                  <p className="text-muted-text">No snapshots recorded yet.</p>
                ) : (
                  health.history.slice(0, 8).map((h) => (
                    <div key={h._id} className="flex justify-between py-micro border-b border-border-line last:border-0">
                      <span>{h.overall} ({h.anomaliesCount} anomalies)</span>
                      <span className="text-muted-text">{formatDateTime(h.createdAt)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </>
      )}
    </AdminLayout>
  );
}
