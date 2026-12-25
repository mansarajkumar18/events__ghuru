import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { formatDateTimeIst, formatInr } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';
import { QrCodeSvg } from '../../components/ui/QrCodeSvg';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';

interface GroupMemberItem {
  id: string;
  name: string;
  email: string;
  isHost: boolean;
  votedOption: string | null;
  shareAmountInr: number;
  paymentStatus: 'PENDING' | 'PAID' | 'COVERED_BY_HOST' | 'DROPPED';
}

interface GroupDetailResponse {
  group: {
    id: string;
    code: string;
    name: string;
    payMode: 'SPLIT' | 'HOST_PAYS_ALL';
    status: string;
    maxMembers: number;
    lockedOption: string | null;
    paymentDeadlineAt: string;
    inviteRevoked: boolean;
    members: GroupMemberItem[];
  };
  event: EventDoc | null;
  voteOptions: string[];
  votes: Array<{ option: string; count: number }>;
  isHost: boolean;
}

export function GroupGhuruPage() {
  const { code } = useParams();
  const { user } = useAuth();
  const [data, setData] = useState<GroupDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [joinName, setJoinName] = useState(user?.name || '');
  const [joinEmail, setJoinEmail] = useState(user?.email || '');
  const [copyToast, setCopyToast] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<GroupDetailResponse>(`/groups/${code}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load group outing');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [code, user?.id]);

  useEffect(() => {
    if (user?.name && !joinName) setJoinName(user.name);
    if (user?.email && !joinEmail) setJoinEmail(user.email);
  }, [user?.name, user?.email]);

  if (loading) return <div className="max-w-container-max mx-auto p-md"><CardSkeleton count={2} /></div>;
  if (error || !data) return <div className="max-w-container-max mx-auto p-md"><ErrorRetry message={error || 'Not found'} onRetry={load} /></div>;

  const { group, event, voteOptions, votes, isHost } = data;
  const activeMembers = group.members.filter((m) => m.paymentStatus !== 'DROPPED');
  const totalVotes = Math.max(1, votes.reduce((s, v) => s + v.count, 0));
  const inviteUrl = `${window.location.origin}/groups/${group.code}`;
  const currentEmail = (joinEmail || user?.email || '').trim().toLowerCase();

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    try {
      await apiFetch(`/groups/${group.code}/join`, {
        method: 'POST',
        body: JSON.stringify({ name: joinName, email: joinEmail }),
      });
      setMsg('Joined group! You can now vote on the ticket option below.');
      load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to join');
    }
  };

  const handleVote = async (option: string) => {
    setMsg('');
    try {
      await apiFetch(`/groups/${group.code}/vote`, {
        method: 'POST',
        body: JSON.stringify({ email: currentEmail, option }),
      });
      setMsg(`Vote saved for "${option}".`);
      load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Join the group first before voting.');
    }
  };

  const handleLock = async (option: string) => {
    try {
      await apiFetch(`/groups/${group.code}/lock`, {
        method: 'POST',
        body: JSON.stringify({ option }),
      });
      setMsg(`Choice locked to "${option}". Ready for member shares!`);
      load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to lock choice');
    }
  };

  const handlePayShare = async (memberId: string, coverByHost = false) => {
    try {
      await apiFetch(`/groups/${group.code}/members/${memberId}/pay`, {
        method: 'POST',
        body: JSON.stringify({ coverByHost }),
      });
      load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to update share status');
    }
  };

  const handleRemove = async (memberId: string) => {
    try {
      await apiFetch(`/groups/${group.code}/members/${memberId}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to remove member');
    }
  };

  const handleRevoke = async () => {
    try {
      await apiFetch(`/groups/${group.code}/revoke`, { method: 'POST' });
      load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to toggle invite link');
    }
  };

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg eg-page-enter">
      {/* Header Banner */}
      <section className="bg-deep-navy text-card-surface rounded-lg p-lg flex flex-col md:flex-row justify-between gap-lg">
        <div className="flex flex-col gap-xs max-w-2xl">
          <div className="flex flex-wrap items-center gap-xs">
            <StatusPill label={group.status} tone={group.status === 'CONFIRMED' ? 'success' : 'purple'} surface="dark" />
            <span className="font-label text-label-sm text-purple-light tabular-nums">{group.code}</span>
            {group.inviteRevoked && <StatusPill label="Invite Revoked" tone="error" surface="dark" />}
          </div>
          <h1 className="font-headline text-headline-lg">{group.name}</h1>
          {event && (
            <Link to={`/events/${event.slug}`} className="font-body text-body-lg text-purple-light hover:underline">
              {event.title} • {event.venueName}, {event.city}
            </Link>
          )}
          <p className="font-label text-label-sm text-purple-light tabular-nums">
            Deadline: {formatDateTimeIst(group.paymentDeadlineAt)} • Mode:{' '}
            {group.payMode === 'SPLIT' ? 'Split per person' : 'Host covers all'}
          </p>
          <div className="flex flex-wrap gap-xs pt-xs">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(inviteUrl).catch(() => {});
                setCopyToast('Invite link copied!');
                setTimeout(() => setCopyToast(''), 2000);
              }}
              className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md"
            >
              {copyToast || 'Copy Invite Link'}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`Join my Group Ghuru "${group.name}" to vote and book together: ${inviteUrl}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-success font-label text-label-md inline-flex items-center gap-micro"
            >
              Share on WhatsApp
            </a>
            {isHost && (
              <button
                type="button"
                onClick={handleRevoke}
                className="min-h-[44px] px-md rounded-md bg-navy-surface border border-card-surface/20 text-card-surface font-label text-label-sm"
              >
                {group.inviteRevoked ? 'Re-enable Invite' : 'Revoke Invite'}
              </button>
            )}
          </div>
        </div>
        <div className="bg-card-surface p-sm rounded-lg self-start shrink-0">
          <QrCodeSvg value={inviteUrl} size={112} />
        </div>
      </section>

      {msg && (
        <div role="status" className="px-md py-sm rounded-md bg-purple-light text-purple-deep font-label text-label-md">
          {msg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        {/* Voting + Join */}
        <div className="lg:col-span-6 flex flex-col gap-md">
          <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-md text-main-text">
                {group.lockedOption ? `Locked Option: ${group.lockedOption}` : 'Vote on Ticket Tier'}
              </h2>
              <span className="font-label text-label-sm text-secondary-text tabular-nums">
                {activeMembers.length}/{group.maxMembers} members
              </span>
            </div>

            <div className="flex flex-col gap-xs">
              {voteOptions.map((opt) => {
                const tally = votes.find((v) => v.option === opt)?.count || 0;
                const pct = Math.round((tally / totalVotes) * 100);
                return (
                  <div key={opt} className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-micro">
                    <div className="flex items-center justify-between gap-xs">
                      <span className="font-label text-label-md text-main-text">{opt}</span>
                      <span className="font-label text-label-sm text-secondary-text tabular-nums">
                        {tally} vote{tally === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-border-line overflow-hidden">
                      <div className="h-full bg-electric-purple transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex flex-wrap gap-xs pt-micro">
                      {!group.lockedOption && (
                        <button
                          type="button"
                          onClick={() => handleVote(opt)}
                          className="min-h-[36px] px-sm rounded-md border border-border-line bg-card-surface font-label text-label-sm text-main-text hover:border-electric-purple"
                        >
                          Vote for this
                        </button>
                      )}
                      {isHost && !group.lockedOption && (
                        <button
                          type="button"
                          onClick={() => handleLock(opt)}
                          className="min-h-[36px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm"
                        >
                          Lock Choice (Host)
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {!group.inviteRevoked && group.status !== 'EXPIRED' && (
            <section className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-xs">
              <h2 className="font-title text-title-md text-main-text">Join This Group</h2>
              <form onSubmit={handleJoin} className="flex flex-col sm:flex-row gap-xs">
                <input
                  type="text"
                  required
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  placeholder="Your name"
                  className="flex-1 min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md"
                />
                <input
                  type="email"
                  required
                  value={joinEmail}
                  onChange={(e) => setJoinEmail(e.target.value)}
                  placeholder="Your email"
                  className="flex-1 min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md shrink-0"
                >
                  Join
                </button>
              </form>
            </section>
          )}
        </div>

        {/* Members & Split-Pay Wallet */}
        <section className="lg:col-span-6 bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-title-md text-main-text">Members &amp; Split Shares</h2>
            <span className="font-label text-label-sm text-secondary-text">TEST / SIMULATED</span>
          </div>
          <div className="flex flex-col gap-xs">
            {activeMembers.map((m) => (
              <div
                key={m.id}
                className="p-sm rounded-md bg-page-bg border border-border-line flex flex-wrap items-center justify-between gap-sm"
              >
                <div className="min-w-0">
                  <p className="font-label text-label-lg text-main-text">
                    {m.name} {m.isHost && <span className="text-purple-deep text-label-sm">(Host)</span>}
                  </p>
                  <p className="font-body text-caption text-secondary-text truncate">
                    {m.votedOption ? `Voted: ${m.votedOption}` : 'Has not voted yet'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-xs">
                  <span className="font-price text-label-lg text-main-text tabular-nums">
                    {m.shareAmountInr === 0 ? 'Free' : formatInr(m.shareAmountInr)}
                  </span>
                  <StatusPill
                    label={m.paymentStatus}
                    tone={m.paymentStatus === 'PENDING' ? 'warning' : 'success'}
                  />
                  {m.paymentStatus === 'PENDING' && (
                    <button
                      type="button"
                      onClick={() => handlePayShare(m.id, false)}
                      className="min-h-[36px] px-sm rounded-md bg-vibrant-orange text-deep-navy font-label text-label-sm"
                    >
                      Pay Share (Test)
                    </button>
                  )}
                  {isHost && m.paymentStatus === 'PENDING' && !m.isHost && (
                    <>
                      <button
                        type="button"
                        onClick={() => handlePayShare(m.id, true)}
                        className="min-h-[36px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm"
                      >
                        Cover
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemove(m.id)}
                        className="min-h-[36px] px-xs font-label text-label-sm text-error hover:underline"
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
