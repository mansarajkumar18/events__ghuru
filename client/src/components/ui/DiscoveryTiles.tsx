import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatInr } from '../../lib/format';
import { getCityAccent } from '../../styles/cityAccents';
import { EventImage } from './EventImage';
import { StatusPill } from './StatusPill';

export function CitySelector({
  cities,
  value,
  onChange,
  variant = 'dark',
}: {
  cities: string[];
  value: string;
  onChange: (city: string) => void;
  variant?: 'dark' | 'light';
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`Select city, currently ${value === 'All' ? 'All Cities' : value}`}
        className={`min-h-[44px] px-xs sm:px-sm rounded-full font-label text-label-md inline-flex items-center gap-micro border transition-colors whitespace-nowrap ${
          variant === 'dark'
            ? 'bg-navy-surface text-card-surface border-card-surface/15 hover:border-electric-purple'
            : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple'
        }`}
      >
        <span className="material-symbols-outlined text-[18px] text-electric-purple shrink-0" aria-hidden="true">
          location_on
        </span>
        <span>{value === 'All' ? 'All Cities' : value}</span>
        <span className="material-symbols-outlined text-[16px] opacity-80 shrink-0" aria-hidden="true">
          expand_more
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Choose city"
          className="absolute left-0 mt-xs w-52 bg-card-surface text-main-text rounded-lg shadow-lg border border-border-line py-xs z-50"
        >
          {cities.map((c) => {
            const accent = getCityAccent(c);
            return (
              <button
                key={c}
                type="button"
                role="option"
                aria-selected={value === c}
                onClick={() => {
                  onChange(c);
                  setOpen(false);
                }}
                className={`w-full min-h-[44px] text-left px-md py-xs font-label text-label-md flex items-center justify-between hover:bg-purple-light/50 ${
                  value === c ? 'text-purple-deep bg-purple-light' : ''
                }`}
              >
                <span className="flex items-center gap-xs">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: accent.accentCssVar }}
                    aria-hidden="true"
                  />
                  {c === 'All' ? 'All Cities' : c}
                </span>
                {value === c && (
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    check
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CategoryTile({
  name,
  description,
  count,
  to,
  disabled = false,
}: {
  name: string;
  description: string;
  count: number;
  to: string;
  disabled?: boolean;
}) {
  const inner = (
    <div
      className={`group relative rounded-lg overflow-hidden border border-border-line bg-deep-navy shadow-md aspect-[4/5] flex flex-col justify-end ${
        disabled ? 'opacity-70 cursor-not-allowed' : 'eg-card-hover'
      }`}
    >
      <EventImage
        alt={`${name} experiences`}
        category={name}
        aspectClass="aspect-[4/5]"
        className="absolute inset-0"
        imgClassName={disabled ? '' : 'group-hover:scale-105 transition-transform duration-300 motion-reduce:transition-none motion-reduce:transform-none'}
      />
      <div className="absolute inset-0 bg-gradient-to-t from-deep-navy via-deep-navy/45 to-transparent" />
      <div className="relative z-10 p-md flex flex-col gap-micro text-card-surface">
        <span className="px-xs py-micro rounded-full bg-card-surface/15 backdrop-blur-sm font-label text-label-sm w-fit tabular-nums">
          {count > 0 ? `${count} live` : 'Coming soon'}
        </span>
        <span className="font-title text-title-md">{name}</span>
        <span className="font-body text-caption text-purple-light line-clamp-2">{description}</span>
      </div>
    </div>
  );

  if (disabled) return inner;
  return <Link to={to}>{inner}</Link>;
}

export function CityTile({
  name,
  eventCount,
  selected = false,
  onClick,
}: {
  name: string;
  eventCount: number;
  selected?: boolean;
  onClick?: () => void;
}) {
  const accent = getCityAccent(name);
  return (
    <button
      type="button"
      onClick={onClick}
      className={`p-md rounded-lg border text-left transition-all flex flex-col gap-xs min-h-[112px] ${
        selected
          ? 'bg-deep-navy text-card-surface border-electric-purple shadow-md'
          : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple shadow-sm eg-card-hover'
      }`}
    >
      <div className="flex items-center justify-between gap-xs">
        <span
          className="w-10 h-10 rounded-md inline-flex items-center justify-center shrink-0"
          style={{
            backgroundColor: selected ? 'rgba(255,255,255,0.12)' : accent.tintCssVar,
            color: selected ? 'var(--eg-surface)' : accent.accentCssVar,
          }}
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            {accent.icon}
          </span>
        </span>
        <span
          className={`px-xs py-micro rounded-full font-label text-label-sm tabular-nums ${
            selected ? 'bg-card-surface/15 text-purple-light' : 'bg-page-bg text-secondary-text'
          }`}
        >
          {eventCount > 0 ? `${eventCount} live` : 'Coming soon'}
        </span>
      </div>
      <div>
        <p className="font-title text-title-md">{name}</p>
        <p className={`font-body text-caption line-clamp-1 ${selected ? 'text-purple-light' : 'text-secondary-text'}`}>
          {accent.tagline}
        </p>
      </div>
    </button>
  );
}

export function TrustBadge({
  verified = true,
  label = 'KYC Verified Organizer',
}: {
  verified?: boolean;
  label?: string;
}) {
  return (
    <StatusPill
      label={label}
      tone={verified ? 'success' : 'warning'}
    />
  );
}

export function PriceBlock({
  baseInr,
  convenienceFeeInr = 0,
  gstInr = 0,
  discountInr = 0,
  showBreakupToggle = true,
}: {
  baseInr: number;
  convenienceFeeInr?: number;
  gstInr?: number;
  discountInr?: number;
  showBreakupToggle?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const allIn = Math.max(0, baseInr + convenienceFeeInr + gstInr - discountInr);

  return (
    <div className="relative inline-flex flex-col gap-micro">
      <div className="flex items-baseline gap-xs flex-wrap">
        <span className="font-price text-price-lg text-main-text tabular-nums">
          {allIn === 0 ? 'Free' : formatInr(allIn)}
        </span>
        {allIn > 0 && (
          <span className="font-label text-label-sm text-secondary-text">all-in incl. GST</span>
        )}
        {showBreakupToggle && allIn > 0 && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="font-label text-label-sm text-purple-deep underline hover:text-electric-purple"
          >
            {open ? 'Hide breakup' : 'Price breakup'}
          </button>
        )}
      </div>

      {open && (
        <div
          role="region"
          aria-label="Ticket price breakup"
          className="mt-micro p-sm rounded-md bg-page-bg border border-border-line shadow-md text-body-sm space-y-micro min-w-[230px]"
        >
          <div className="flex justify-between tabular-nums">
            <span className="text-secondary-text">Ticket Base</span>
            <span className="font-price text-main-text">{formatInr(baseInr)}</span>
          </div>
          <div className="flex justify-between tabular-nums">
            <span className="text-secondary-text">Convenience Fee</span>
            <span className="font-price text-main-text">{formatInr(convenienceFeeInr)}</span>
          </div>
          <div className="flex justify-between tabular-nums">
            <span className="text-secondary-text">GST (18% on fee)</span>
            <span className="font-price text-main-text">{formatInr(gstInr)}</span>
          </div>
          {discountInr > 0 && (
            <div className="flex justify-between tabular-nums text-success">
              <span>Discount / Promo</span>
              <span className="font-price">-{formatInr(discountInr)}</span>
            </div>
          )}
          <div className="pt-micro border-t border-border-line flex justify-between font-label text-label-md tabular-nums">
            <span>All-In Payable</span>
            <span>{formatInr(allIn)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function RatingBlock({
  avg,
  count,
}: {
  avg: number;
  count: number;
}) {
  if (count <= 0) {
    return (
      <span className="font-label text-label-sm text-secondary-text">
        No verified reviews yet
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-micro font-label text-label-md text-main-text tabular-nums">
      <span className="material-symbols-outlined text-[18px] text-warning" aria-hidden="true">
        star
      </span>
      <strong>{avg.toFixed(1)}</strong>
      <span className="text-secondary-text">({count.toLocaleString('en-IN')} verified)</span>
    </span>
  );
}

export function WishlistButton({
  saved,
  disabled = false,
  onToggle,
}: {
  saved: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      aria-pressed={saved}
      aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
      className={`min-w-[44px] min-h-[44px] px-sm rounded-full border inline-flex items-center justify-center gap-micro font-label text-label-md transition-colors disabled:opacity-50 ${
        saved
          ? 'bg-error/10 border-error/30 text-error'
          : 'bg-card-surface border-border-line text-main-text hover:border-electric-purple'
      }`}
    >
      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
        {saved ? 'favorite' : 'favorite_border'}
      </span>
      <span>{saved ? 'Saved' : 'Save'}</span>
    </button>
  );
}
