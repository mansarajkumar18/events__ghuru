import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDateIst } from '../../lib/format';
import { StatusPill } from '../ui/StatusPill';

export interface TrustPassportData {
  brandName: string;
  kycVerified: boolean;
  kycVerifiedSince: string | null;
  gstVerified: boolean;
  bankVerified: boolean;
  payoutStanding: 'VERIFIED' | 'PENDING';
  liveEventCount: number;
  eventsCompleted: number;
  ordersCount: number;
  refundCount: number;
  refundRatePct: number | null;
  medianRefundHours: number | null;
  ratingAvg: number;
  ratingCount: number;
  followerCount: number;
  eventSignals: {
    instantQr: boolean;
    allInPricing: boolean;
    refundPolicyClear: boolean;
  };
  definitions: {
    kyc: string;
    refundRate: string;
    medianRefundTime: string;
    rating: string;
  };
}

export function TrustPassportCard({
  organizerUserId,
  passport,
  isFollowing,
  followBusy,
  onToggleFollow,
}: {
  organizerUserId: string;
  passport: TrustPassportData;
  isFollowing: boolean;
  followBusy: boolean;
  onToggleFollow: () => void;
}) {
  const [showDefs, setShowDefs] = useState(false);

  const metrics: Array<{ label: string; value: string; hint?: string }> = [
    { label: 'Upcoming', value: String(passport.liveEventCount) },
    ...(passport.eventsCompleted > 0
      ? [{ label: 'Completed', value: String(passport.eventsCompleted) }]
      : []),
    ...(passport.ordersCount > 0
      ? [{ label: 'Orders', value: passport.ordersCount.toLocaleString('en-IN') }]
      : []),
    ...(passport.ratingCount > 0
      ? [
          {
            label: 'Rating',
            value: `${passport.ratingAvg.toFixed(1)} ★`,
            hint: `${passport.ratingCount} verified`,
          },
        ]
      : []),
    ...(passport.refundRatePct !== null
      ? [{ label: 'Refund Rate', value: `${passport.refundRatePct}%` }]
      : []),
    ...(passport.medianRefundHours !== null
      ? [
          {
            label: 'Median Refund',
            value:
              passport.medianRefundHours >= 48
                ? `${Math.round(passport.medianRefundHours / 24)}d`
                : `${passport.medianRefundHours}h`,
          },
        ]
      : []),
  ];

  return (
    <div className="bg-card-surface border border-border-line rounded-lg p-md shadow-md flex flex-col gap-sm">
      <div className="flex items-start justify-between gap-xs">
        <div className="flex items-center gap-sm min-w-0">
          <span className="w-11 h-11 rounded-full bg-deep-navy text-card-surface font-headline text-label-lg inline-flex items-center justify-center shrink-0">
            {passport.brandName.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <span className="font-label text-label-sm uppercase text-purple-deep block">
              Trust Passport
            </span>
            <Link
              to={`/organizers/${organizerUserId}`}
              className="font-title text-label-lg text-main-text hover:text-electric-purple truncate block"
            >
              {passport.brandName}
            </Link>
            {passport.kycVerified && passport.kycVerifiedSince && (
              <p className="font-body text-caption text-secondary-text">
                KYC verified {formatDateIst(passport.kycVerifiedSince)}
              </p>
            )}
          </div>
        </div>
        <StatusPill
          label={passport.kycVerified ? 'Verified Host' : 'Unverified'}
          tone={passport.kycVerified ? 'success' : 'warning'}
        />
      </div>

      {/* Real event & organizer verification chips */}
      <div className="flex flex-wrap gap-micro">
        {passport.gstVerified && (
          <span className="px-xs py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text">
            GST Checked
          </span>
        )}
        {passport.bankVerified && (
          <span className="px-xs py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text">
            Bank Verified
          </span>
        )}
        {passport.eventSignals.instantQr && (
          <span className="px-xs py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text">
            Instant QR
          </span>
        )}
        {passport.eventSignals.allInPricing && (
          <span className="px-xs py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text">
            All-In Price
          </span>
        )}
        {passport.eventSignals.refundPolicyClear && (
          <span className="px-xs py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text">
            Clear Refund Policy
          </span>
        )}
      </div>

      {/* Dynamic metrics grid — hides empty/unearned metrics honestly */}
      <div className="grid grid-cols-3 gap-xs py-xs border-y border-border-line text-center tabular-nums">
        {metrics.slice(0, 6).map((m) => (
          <div key={m.label}>
            <p className="font-price text-label-lg text-main-text">{m.value}</p>
            <p className="font-label text-label-sm text-secondary-text">{m.label}</p>
            {m.hint && <p className="font-body text-caption text-secondary-text">{m.hint}</p>}
          </div>
        ))}
      </div>

      {passport.ratingCount === 0 && (
        <p className="font-body text-body-sm text-secondary-text">
          New verified host listing — attendee reviews unlock after checked-in showtime.
        </p>
      )}

      {/* Traceable definitions disclosure */}
      <button
        type="button"
        aria-expanded={showDefs}
        onClick={() => setShowDefs((v) => !v)}
        className="w-fit font-label text-label-sm text-purple-deep hover:underline inline-flex items-center gap-micro"
      >
        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
          info
        </span>
        {showDefs ? 'Hide metric definitions' : 'How these metrics are calculated'}
      </button>

      {showDefs && (
        <dl className="p-xs px-sm rounded-md bg-page-bg border border-border-line space-y-micro font-body text-caption text-secondary-text">
          <div>
            <dt className="font-label text-label-sm text-main-text">KYC &amp; Payout Standing</dt>
            <dd>{passport.definitions.kyc}</dd>
          </div>
          <div>
            <dt className="font-label text-label-sm text-main-text">Refund Rate</dt>
            <dd>{passport.definitions.refundRate}</dd>
          </div>
          <div>
            <dt className="font-label text-label-sm text-main-text">Median Refund Time</dt>
            <dd>{passport.definitions.medianRefundTime}</dd>
          </div>
          <div>
            <dt className="font-label text-label-sm text-main-text">Verified Rating</dt>
            <dd>{passport.definitions.rating}</dd>
          </div>
        </dl>
      )}

      <div className="flex items-center gap-xs pt-micro">
        <button
          type="button"
          onClick={onToggleFollow}
          disabled={followBusy}
          className={`flex-1 min-h-[44px] px-sm rounded-md font-label text-label-md inline-flex items-center justify-center gap-micro transition ${
            isFollowing
              ? 'bg-purple-light text-purple-deep border border-electric-purple'
              : 'bg-deep-navy text-card-surface hover:bg-navy-surface'
          }`}
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            {isFollowing ? 'check' : 'person_add'}
          </span>
          {isFollowing ? 'Following' : 'Follow'}
        </button>
        <Link
          to={`/organizers/${organizerUserId}`}
          className="min-h-[44px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-md text-main-text inline-flex items-center hover:border-electric-purple"
        >
          View Profile
        </Link>
      </div>
    </div>
  );
}
