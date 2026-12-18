import { useEffect, useState } from 'react';
import { apiFetch } from '../../../lib/api';
import { formatDateTime, formatInrRaw } from '../../../lib/format';
import { StatusPill } from '../../ui/StatusPill';
import { ErrorRetry } from '../../ui/StateViews';

interface User360Payload {
  profile: {
    id: string;
    name: string;
    email: string;
    phone: string;
    role: string;
    status: 'ACTIVE' | 'SUSPENDED';
    city: string;
    interests: string[];
    ghuruCoins: number;
    signupSource: string;
    emailVerified: boolean;
    phoneVerified: boolean;
    marketingOptIn: boolean;
    suspendedUntil?: string | null;
    suspensionReason?: string | null;
    flaggedForReview: boolean;
    flagReason?: string | null;
    createdAt: string;
  };
  metrics: {
    totalSpendInr: number;
    ordersCount: number;
    refundsCount: number;
    refundRatePct: number;
    failedPaymentsCount: number;
    ticketsCount: number;
  };
  riskFlags: Array<{
    code: string;
    severity: 'WARNING' | 'CRITICAL';
    label: string;
    detail: string;
  }>;
  bookings: Array<{
    id: string;
    bookingCode: string;
    eventTitle: string;
    city: string;
    sessionDate: string;
    status: string;
    totalInr: number;
    createdAt: string;
    tickets: Array<{ id: string; ticketCode: string; tierName: string; seatLabel?: string | null; status: string }>;
  }>;
  payments: Array<{ id: string; txnRef: string; method: string; provider: string; amountInr: number; status: string; paidAt: string }>;
  refunds: Array<{ id: string; amountInr: number; reason: string; status: string; requestedAt: string; booking: { bookingCode: string; eventTitle: string } }>;
  sessions: Array<{ id: string; deviceLabel: string; ipAddress: string | null; userAgent: string | null; createdAt: string; revokedAt: string | null }>;
  notes: Array<{ id: string; authorName: string; note: string; createdAt: string }>;
  coinTransactions: Array<{ id: string; delta: number; balanceAfter: number; reason: string; createdAt: string }>;
  reviews: Array<{ _id: string; eventTitle: string; rating: number; comment: string; createdAt: string }>;
  reports: Array<{ _id: string; targetTitle: string; reason: string; status: string }>;
}

export function User360Drawer({
  userId,
  canRevealPii,
  onClose,
  onMutated,
}: {
  userId: string;
  canRevealPii: boolean;
  onClose: () => void;
  onMutated: () => void;
}) {
  const [data, setData] = useState<User360Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'overview' | 'bookings' | 'engagement' | 'devices'>('overview');

  const [revealedPii, setRevealedPii] = useState<{ email: string; phone: string } | null>(null);
  const [piiReason, setPiiReason] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [suspendDuration, setSuspendDuration] = useState('168'); // 7d default
  const [noteText, setNoteText] = useState('');
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setData(await apiFetch<User360Payload>(`/admin/users/${userId}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load User 360 profile');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    setRevealedPii(null);
  }, [userId]);

  const runAction = async (fn: () => Promise<void>, successMsg: string) => {
    if (busy) return;
    setBusy(true);
    setFeedback('');
    try {
      await fn();
      setFeedback(successMsg);
      setActionReason('');
      await load();
      onMutated();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-deep-navy/70 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="User 360 Profile"
    >
      <div className="bg-card-surface w-full max-w-4xl h-full overflow-y-auto p-md md:p-lg flex flex-col gap-md shadow-2xl">
        <div className="flex items-start justify-between gap-sm pb-sm border-b border-border-line sticky top-0 bg-card-surface z-10">
          <div>
            <span className="font-label text-label-sm uppercase text-electric-purple">
              User 360 Profile
            </span>
            <h2 className="font-headline text-headline-md text-main-text">
              {data?.profile.name || 'Loading user...'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close User 360"
            className="w-10 h-10 rounded-full bg-page-bg border border-border-line inline-flex items-center justify-center shrink-0"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {loading ? (
          <div className="flex flex-col gap-sm">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-lg bg-page-bg animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <ErrorRetry message={error} onRetry={load} />
        ) : (
          data && (
            <>
              {/* Header Badges + Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-sm">
                <div className="flex flex-wrap items-center gap-xs">
                  <StatusPill label={data.profile.role} tone="purple" />
                  <StatusPill
                    label={data.profile.status}
                    tone={data.profile.status === 'ACTIVE' ? 'success' : 'error'}
                  />
                  {data.profile.flaggedForReview && (
                    <StatusPill label="Flagged for Review" tone="warning" />
                  )}
                  <StatusPill
                    label={data.profile.marketingOptIn ? 'Consented' : 'Opted Out'}
                    tone={data.profile.marketingOptIn ? 'success' : 'neutral'}
                  />
                </div>

                <div className="flex flex-wrap gap-micro">
                  {(['overview', 'bookings', 'engagement', 'devices'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTab(t)}
                      className={`min-h-[36px] px-sm rounded-full font-label text-label-sm capitalize ${
                        tab === t
                          ? 'bg-deep-navy text-card-surface'
                          : 'bg-page-bg border border-border-line text-muted-text'
                      }`}
                    >
                      {t === 'engagement' ? 'Reviews & Coins' : t === 'devices' ? 'Devices & Notes' : t}
                    </button>
                  ))}
                </div>
              </div>

              {feedback && (
                <p className="p-sm rounded-md bg-purple-light text-electric-purple font-label text-label-md">
                  {feedback}
                </p>
              )}

              {/* TAB 1: OVERVIEW & ACTIONS */}
              {tab === 'overview' && (
                <div className="flex flex-col gap-md">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-sm">
                    <div className="p-sm rounded-md bg-page-bg border border-border-line">
                      <span className="font-label text-label-sm uppercase text-muted-text">Total Spend</span>
                      <p className="font-price text-title-md tabular-nums">
                        {formatInrRaw(data.metrics.totalSpendInr)}
                      </p>
                    </div>
                    <div className="p-sm rounded-md bg-page-bg border border-border-line">
                      <span className="font-label text-label-sm uppercase text-muted-text">Orders / Tickets</span>
                      <p className="font-price text-title-md tabular-nums">
                        {data.metrics.ordersCount} / {data.metrics.ticketsCount}
                      </p>
                    </div>
                    <div className="p-sm rounded-md bg-page-bg border border-border-line">
                      <span className="font-label text-label-sm uppercase text-muted-text">Refund Rate</span>
                      <p className="font-price text-title-md tabular-nums">
                        {data.metrics.refundsCount} ({data.metrics.refundRatePct}%)
                      </p>
                    </div>
                    <div className="p-sm rounded-md bg-page-bg border border-border-line">
                      <span className="font-label text-label-sm uppercase text-muted-text">Ghuru Coins</span>
                      <p className="font-price text-title-md tabular-nums">{data.profile.ghuruCoins}</p>
                    </div>
                  </div>

                  {/* Masked PII + Audit-Logged Reveal */}
                  <div className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-sm">
                    <div className="flex flex-wrap items-center justify-between gap-sm">
                      <div>
                        <p className="font-label text-label-sm uppercase text-muted-text">
                          Account &amp; Contact (Masked by Default)
                        </p>
                        <p className="font-body text-body-md text-main-text mt-micro">
                          Email: <strong>{revealedPii?.email || data.profile.email}</strong> (
                          {data.profile.emailVerified ? 'Verified' : 'Unverified'}) • Phone:{' '}
                          <strong>{revealedPii?.phone || data.profile.phone}</strong> (
                          {data.profile.phoneVerified ? 'Verified' : 'Unverified'})
                        </p>
                        <p className="font-label text-label-sm text-muted-text mt-micro">
                          ID: {data.profile.id} • City: {data.profile.city} • Source:{' '}
                          {data.profile.signupSource} • Joined {formatDateTime(data.profile.createdAt)}
                        </p>
                      </div>
                    </div>

                    {canRevealPii && !revealedPii && (
                      <div className="flex flex-wrap gap-xs pt-xs border-t border-border-line">
                        <input
                          type="text"
                          value={piiReason}
                          onChange={(e) => setPiiReason(e.target.value)}
                          placeholder="Audit reason to reveal PII (e.g. Support ticket #412)..."
                          className="flex-1 min-w-[200px] h-[40px] px-sm rounded-md border border-border-line bg-card-surface"
                        />
                        <button
                          type="button"
                          disabled={busy || !piiReason.trim()}
                          onClick={async () => {
                            const res = await apiFetch<{ email: string; phone: string }>(
                              `/admin/users/${userId}/reveal-pii`,
                              { method: 'POST', body: JSON.stringify({ reason: piiReason }) }
                            );
                            setRevealedPii(res);
                            setFeedback('PII revealed and logged in Admin Audit Trail.');
                          }}
                          className="min-h-[40px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-sm disabled:opacity-50"
                        >
                          Reveal PII (Logged)
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Real Risk Flags */}
                  <div className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                    <h3 className="font-headline text-label-lg text-main-text">
                      Account Risk Signals (Real Data Only)
                    </h3>
                    {data.riskFlags.length === 0 ? (
                      <p className="font-body text-label-md text-success">
                        No risk flags detected across refunds, failed payments, shared phones, or devices.
                      </p>
                    ) : (
                      data.riskFlags.map((rf) => (
                        <div
                          key={rf.code}
                          className="p-xs px-sm rounded bg-warning/15 border border-warning/30 flex items-center justify-between gap-sm"
                        >
                          <div>
                            <p className="font-label text-label-md text-main-text">{rf.label}</p>
                            <p className="font-body text-label-sm text-muted-text">{rf.detail}</p>
                          </div>
                          <StatusPill
                            label={rf.severity}
                            tone={rf.severity === 'CRITICAL' ? 'error' : 'warning'}
                          />
                        </div>
                      ))
                    )}
                  </div>

                  {/* Admin Actions */}
                  <section className="p-md rounded-lg border border-border-line flex flex-col gap-sm">
                    <h3 className="font-headline text-title-md text-main-text">
                      Account Actions (Reason &amp; Audit Logged)
                    </h3>
                    <p className="font-body text-label-sm text-muted-text">
                      Policy: Suspending blocks login, revokes sessions, and blocks new bookings.
                      Existing paid VALID tickets are preserved and remain scannable at venue gates.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs">
                      <input
                        type="text"
                        value={actionReason}
                        onChange={(e) => setActionReason(e.target.value)}
                        placeholder="Mandatory reason for action..."
                        className="h-[44px] px-sm rounded-md border border-border-line"
                      />
                      <select
                        value={suspendDuration}
                        onChange={(e) => setSuspendDuration(e.target.value)}
                        className="h-[44px] px-sm rounded-md border border-border-line bg-page-bg font-label text-label-md"
                      >
                        <option value="24">Suspend 24 Hours</option>
                        <option value="168">Suspend 7 Days</option>
                        <option value="720">Suspend 30 Days</option>
                        <option value="0">Permanent Suspension</option>
                      </select>
                    </div>

                    {data.profile.role !== 'ADMIN' && (
                      <div className="flex flex-wrap gap-xs">
                        {data.profile.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            disabled={busy || !actionReason.trim()}
                            onClick={() =>
                              runAction(
                                () =>
                                  apiFetch(`/admin/users/${userId}/status`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({
                                      status: 'SUSPENDED',
                                      durationHours: Number(suspendDuration),
                                      reason: actionReason,
                                    }),
                                  }),
                                'User suspended & active sessions revoked (existing paid tickets preserved).'
                              )
                            }
                            className="min-h-[40px] px-md rounded-md bg-error text-card-surface font-label text-label-sm disabled:opacity-50"
                          >
                            Suspend User
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () =>
                                  apiFetch(`/admin/users/${userId}/status`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({
                                      status: 'ACTIVE',
                                      reason: actionReason || 'Admin reactivation',
                                    }),
                                  }),
                                'User reactivated.'
                              )
                            }
                            className="min-h-[40px] px-md rounded-md bg-success text-card-surface font-label text-label-sm"
                          >
                            Reactivate User
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busy || !actionReason.trim()}
                          onClick={() =>
                            runAction(
                              () =>
                                apiFetch(`/admin/users/${userId}/force-logout`, {
                                  method: 'POST',
                                  body: JSON.stringify({ reason: actionReason }),
                                }),
                              'All active user sessions revoked.'
                            )
                          }
                          className="min-h-[40px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-sm disabled:opacity-50"
                        >
                          Force Logout Sessions
                        </button>

                        <button
                          type="button"
                          disabled={busy || !actionReason.trim()}
                          onClick={() =>
                            runAction(
                              () =>
                                apiFetch(`/admin/users/${userId}/verify-contact`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({
                                    emailVerified: !data.profile.emailVerified,
                                    reason: actionReason,
                                  }),
                                }),
                              `Email marked ${!data.profile.emailVerified ? 'verified' : 'unverified'}.`
                            )
                          }
                          className="min-h-[40px] px-md rounded-md bg-page-bg border border-border-line font-label text-label-sm disabled:opacity-50"
                        >
                          {data.profile.emailVerified ? 'Unverify Email' : 'Verify Email'}
                        </button>

                        <button
                          type="button"
                          disabled={busy || !actionReason.trim()}
                          onClick={() =>
                            runAction(
                              () =>
                                apiFetch(`/admin/users/${userId}/flag`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({
                                    flaggedForReview: !data.profile.flaggedForReview,
                                    reason: actionReason,
                                  }),
                                }),
                              data.profile.flaggedForReview ? 'Flag cleared.' : 'User flagged for review.'
                            )
                          }
                          className="min-h-[40px] px-md rounded-md bg-warning/20 text-main-text font-label text-label-sm disabled:opacity-50"
                        >
                          {data.profile.flaggedForReview ? 'Clear Flag' : 'Flag for Review'}
                        </button>
                      </div>
                    )}

                    {/* Consented Direct Message */}
                    <div className="pt-sm border-t border-border-line flex flex-col gap-xs">
                      <span className="font-label text-label-sm uppercase text-muted-text">
                        Send Consented Notification (In-App)
                      </span>
                      {!data.profile.marketingOptIn ? (
                        <p className="font-body text-label-md text-muted-text">
                          User has opted out of non-transactional communications. Messaging disabled.
                        </p>
                      ) : (
                        <div className="flex flex-col sm:flex-row gap-xs">
                          <input
                            type="text"
                            value={msgSubject}
                            onChange={(e) => setMsgSubject(e.target.value)}
                            placeholder="Subject..."
                            className="h-[40px] px-sm rounded-md border border-border-line flex-1"
                          />
                          <input
                            type="text"
                            value={msgBody}
                            onChange={(e) => setMsgBody(e.target.value)}
                            placeholder="Support / service message..."
                            className="h-[40px] px-sm rounded-md border border-border-line flex-[2]"
                          />
                          <button
                            type="button"
                            disabled={busy || !msgSubject.trim() || !msgBody.trim()}
                            onClick={() =>
                              runAction(
                                async () => {
                                  await apiFetch('/admin/users/communicate', {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      mode: 'SINGLE',
                                      userId,
                                      templateKey: 'SUPPORT_UPDATE',
                                      subject: msgSubject,
                                      body: msgBody,
                                      previewOnly: false,
                                    }),
                                  });
                                  setMsgSubject('');
                                  setMsgBody('');
                                },
                                'Consented message sent & logged.'
                              )
                            }
                            className="min-h-[40px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-sm disabled:opacity-50"
                          >
                            Send
                          </button>
                        </div>
                      )}
                    </div>
                  </section>
                </div>
              )}

              {/* TAB 2: BOOKINGS, PAYMENTS, REFUNDS & TICKETS */}
              {tab === 'bookings' && (
                <div className="flex flex-col gap-md">
                  <h3 className="font-headline text-title-md text-main-text">
                    Bookings &amp; QR Tickets ({data.bookings.length})
                  </h3>
                  {data.bookings.length === 0 ? (
                    <p className="font-body text-body-md text-muted-text">No bookings yet.</p>
                  ) : (
                    data.bookings.map((b) => (
                      <div key={b.id} className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                        <div className="flex items-center justify-between gap-sm">
                          <span className="font-label text-label-lg text-electric-purple tabular-nums">
                            {b.bookingCode} • {b.eventTitle}
                          </span>
                          <div className="flex items-center gap-xs">
                            <span className="font-price tabular-nums">{formatInrRaw(b.totalInr)}</span>
                            <StatusPill label={b.status} tone={b.status === 'CONFIRMED' ? 'success' : 'warning'} />
                          </div>
                        </div>
                        <p className="font-body text-label-sm text-muted-text">
                          {b.sessionDate} • {b.city} • Booked {formatDateTime(b.createdAt)}
                        </p>
                        <div className="flex flex-wrap gap-xs pt-micro">
                          {b.tickets.map((t) => (
                            <span
                              key={t.id}
                              className="px-xs py-micro rounded bg-card-surface border border-border-line font-label text-label-sm tabular-nums"
                            >
                              {t.ticketCode} ({t.seatLabel || t.tierName}) — {t.status}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 3: REVIEWS, REPORTS & COINS */}
              {tab === 'engagement' && (
                <div className="flex flex-col gap-md">
                  <section className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                    <h3 className="font-headline text-title-md text-main-text">
                      Ghuru Coins History (Balance: {data.profile.ghuruCoins})
                    </h3>
                    {data.coinTransactions.length === 0 ? (
                      <p className="font-body text-label-md text-muted-text">
                        No coin ledger entries recorded yet.
                      </p>
                    ) : (
                      data.coinTransactions.map((c) => (
                        <div key={c.id} className="flex justify-between text-label-md py-micro border-b border-border-line last:border-b-0">
                          <span>{c.reason}</span>
                          <span className="font-price tabular-nums">
                            {c.delta > 0 ? `+${c.delta}` : c.delta} (Bal {c.balanceAfter})
                          </span>
                        </div>
                      ))
                    )}
                  </section>

                  <section className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                    <h3 className="font-headline text-title-md text-main-text">
                      Reviews Given ({data.reviews.length})
                    </h3>
                    {data.reviews.map((r) => (
                      <div key={r._id} className="p-xs rounded bg-card-surface border border-border-line">
                        <p className="font-label text-label-md">{r.eventTitle} — {r.rating} ★</p>
                        <p className="font-body text-label-sm text-muted-text">{r.comment}</p>
                      </div>
                    ))}
                  </section>
                </div>
              )}

              {/* TAB 4: DEVICES / SESSIONS & INTERNAL NOTES */}
              {tab === 'devices' && (
                <div className="flex flex-col gap-md">
                  <section className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
                    <h3 className="font-headline text-title-md text-main-text">
                      Login Devices &amp; Sessions ({data.sessions.length})
                    </h3>
                    {data.sessions.length === 0 ? (
                      <p className="font-body text-label-md text-muted-text">No sessions recorded yet.</p>
                    ) : (
                      data.sessions.map((s) => (
                        <div key={s.id} className="p-xs px-sm rounded bg-card-surface border border-border-line flex justify-between items-center gap-sm">
                          <div className="min-w-0">
                            <p className="font-label text-label-md">{s.deviceLabel} • {s.ipAddress || '—'}</p>
                            <p className="font-body text-label-sm text-muted-text truncate">{s.userAgent}</p>
                          </div>
                          <StatusPill
                            label={s.revokedAt ? 'Revoked' : 'Active'}
                            tone={s.revokedAt ? 'error' : 'success'}
                          />
                        </div>
                      ))
                    )}
                  </section>

                  <section className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-sm">
                    <h3 className="font-headline text-title-md text-main-text">
                      Internal Support &amp; Compliance Notes
                    </h3>
                    <div className="flex gap-xs">
                      <input
                        type="text"
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        placeholder="Add internal note (audit logged)..."
                        className="flex-1 h-[44px] px-sm rounded-md border border-border-line bg-card-surface"
                      />
                      <button
                        type="button"
                        disabled={busy || !noteText.trim()}
                        onClick={() =>
                          runAction(
                            async () => {
                              await apiFetch(`/admin/users/${userId}/notes`, {
                                method: 'POST',
                                body: JSON.stringify({ note: noteText }),
                              });
                              setNoteText('');
                            },
                            'Internal note saved.'
                          )
                        }
                        className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md disabled:opacity-50"
                      >
                        Add Note
                      </button>
                    </div>

                    {data.notes.map((n) => (
                      <div key={n.id} className="p-sm rounded bg-card-surface border border-border-line">
                        <p className="font-body text-body-md text-main-text">{n.note}</p>
                        <p className="font-label text-label-sm text-muted-text mt-micro tabular-nums">
                          {n.authorName} • {formatDateTime(n.createdAt)}
                        </p>
                      </div>
                    ))}
                  </section>
                </div>
              )}
            </>
          )
        )}
      </div>
    </div>
  );
}
