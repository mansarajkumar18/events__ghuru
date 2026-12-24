import { StatusPill } from './StatusPill';
import { QrCodeSvg } from './QrCodeSvg';

export function Stepper({
  steps,
  currentIdx,
}: {
  steps: string[];
  currentIdx: number;
}) {
  return (
    <ol aria-label="Progress steps" className="flex flex-wrap items-center gap-xs">
      {steps.map((step, idx) => {
        const state = idx < currentIdx ? 'done' : idx === currentIdx ? 'active' : 'upcoming';
        return (
          <li key={step} className="inline-flex items-center gap-xs">
            <span
              className={`w-7 h-7 rounded-full font-label text-label-sm inline-flex items-center justify-center tabular-nums ${
                state === 'done'
                  ? 'bg-success text-card-surface'
                  : state === 'active'
                    ? 'bg-electric-purple text-card-surface'
                    : 'bg-page-bg border border-border-line text-secondary-text'
              }`}
            >
              {state === 'done' ? '✓' : idx + 1}
            </span>
            <span
              className={`font-label text-label-md ${
                state === 'active' ? 'text-main-text' : 'text-secondary-text'
              }`}
            >
              {step}
            </span>
            {idx < steps.length - 1 && (
              <span className="text-border-line mx-micro" aria-hidden="true">/</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function MediaUploadCard({
  label,
  fileName,
  altText,
  onSelectMockFile,
}: {
  label: string;
  fileName?: string;
  altText?: string;
  onSelectMockFile?: () => void;
}) {
  return (
    <div className="bg-card-surface border border-dashed border-electric-purple/50 rounded-lg p-md flex flex-col gap-xs">
      <div className="flex items-center justify-between gap-sm">
        <span className="font-label text-label-md text-main-text">{label}</span>
        <StatusPill label={fileName ? 'Uploaded' : '16:10 Recommended'} tone={fileName ? 'success' : 'neutral'} />
      </div>
      <p className="font-body text-body-sm text-secondary-text">
        {fileName ? `${fileName} • Alt: ${altText || 'Event poster'}` : 'Upload WebP / JPEG poster (1200×750) with descriptive alt text.'}
      </p>
      {onSelectMockFile && (
        <button
          type="button"
          onClick={onSelectMockFile}
          className="w-fit min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center gap-micro"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">upload</span>
          Choose &amp; Crop Poster
        </button>
      )}
    </div>
  );
}

export function QrPassCard({
  ticketCode,
  eventTitle,
  dateDisplay,
  seatLabel,
  holderName,
  status = 'VALID',
}: {
  ticketCode: string;
  eventTitle: string;
  dateDisplay: string;
  seatLabel: string;
  holderName: string;
  status?: 'VALID' | 'USED' | 'CANCELLED';
}) {
  return (
    <article className="bg-card-surface border border-border-line rounded-lg p-md shadow-md flex items-center justify-between gap-md">
      <div className="flex flex-col gap-micro min-w-0">
        <div className="flex items-center gap-xs">
          <StatusPill label={status} tone={status === 'VALID' ? 'success' : status === 'USED' ? 'purple' : 'error'} />
          <span className="font-label text-label-sm text-secondary-text tabular-nums">{ticketCode}</span>
        </div>
        <h3 className="font-title text-title-md text-main-text truncate">{eventTitle}</h3>
        <p className="font-body text-body-sm text-secondary-text tabular-nums">{dateDisplay}</p>
        <p className="font-label text-label-md text-main-text">
          {holderName} • {seatLabel}
        </p>
      </div>
      <div className="p-xs rounded-md bg-page-bg border border-border-line shrink-0">
        <QrCodeSvg value={ticketCode} size={76} />
      </div>
    </article>
  );
}

/* ---------- Phase 2 Foundation UI Primitives (Showcased inside /design-system Gallery only) ---------- */

export function GroupAvatarStack({
  members,
}: {
  members: Array<{ initials: string; paid?: boolean }>;
}) {
  return (
    <div className="flex items-center gap-xs">
      <div className="flex -space-x-2">
        {members.map((m, idx) => (
          <span
            key={idx}
            className={`w-9 h-9 rounded-full border-2 border-card-surface font-label text-label-sm inline-flex items-center justify-center ${
              m.paid ? 'bg-electric-purple text-card-surface' : 'bg-page-bg text-secondary-text'
            }`}
          >
            {m.initials}
          </span>
        ))}
      </div>
      <span className="font-body text-caption text-secondary-text tabular-nums">
        {members.filter((m) => m.paid).length}/{members.length} paid
      </span>
    </div>
  );
}

export function VoteBar({
  optionLabel,
  votes,
  totalVotes,
  selected = false,
}: {
  optionLabel: string;
  votes: number;
  totalVotes: number;
  selected?: boolean;
}) {
  const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
  return (
    <div className={`p-sm rounded-md border ${selected ? 'border-electric-purple bg-purple-light/40' : 'border-border-line bg-card-surface'}`}>
      <div className="flex justify-between font-label text-label-md mb-micro">
        <span>{optionLabel}</span>
        <span className="tabular-nums text-secondary-text">{votes} votes ({pct}%)</span>
      </div>
      <div className="w-full h-2 rounded-full bg-page-bg overflow-hidden">
        <div style={{ width: `${pct}%` }} className="h-full rounded-full bg-electric-purple" />
      </div>
    </div>
  );
}

export function SplitPayRow({
  memberName,
  amountLabel,
  paid,
}: {
  memberName: string;
  amountLabel: string;
  paid: boolean;
}) {
  return (
    <div className="p-sm rounded-md bg-card-surface border border-border-line flex items-center justify-between gap-sm">
      <div className="flex items-center gap-xs">
        <span className="font-label text-label-md text-main-text">{memberName}</span>
        <StatusPill label={paid ? 'Paid Share' : 'Pending'} tone={paid ? 'success' : 'warning'} />
      </div>
      <span className="font-price text-price-md text-main-text tabular-nums">{amountLabel}</span>
    </div>
  );
}

export function TrustPassportCard({
  organizerName,
  kycStatus = 'VERIFIED',
  metricsSummary,
}: {
  organizerName: string;
  kycStatus?: 'VERIFIED' | 'PENDING';
  metricsSummary: string;
}) {
  return (
    <article className="bg-card-surface border border-border-line rounded-lg p-md shadow-sm flex flex-col gap-xs">
      <div className="flex items-center justify-between gap-sm">
        <span className="font-title text-title-md text-main-text">{organizerName}</span>
        <StatusPill label={kycStatus === 'VERIFIED' ? 'KYC Verified' : 'KYC Pending'} tone={kycStatus === 'VERIFIED' ? 'success' : 'warning'} />
      </div>
      <p className="font-body text-body-sm text-secondary-text">{metricsSummary}</p>
    </article>
  );
}

export function PlanTimelineCard({
  stepTime,
  title,
  subtitle,
}: {
  stepTime: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="flex items-start gap-sm">
      <span className="px-xs py-micro rounded-md bg-purple-light text-purple-deep font-label text-label-sm tabular-nums shrink-0">
        {stepTime}
      </span>
      <div>
        <p className="font-label text-label-md text-main-text">{title}</p>
        <p className="font-body text-body-sm text-secondary-text">{subtitle}</p>
      </div>
    </div>
  );
}
