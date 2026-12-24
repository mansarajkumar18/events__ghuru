import { formatInr } from '../../lib/format';
import { FilterChip } from './Primitives';

export interface FacetOption {
  value: string;
  label: string;
  count?: number;
}

export function FilterFacetGroup({
  title,
  options,
  selected,
  onSelect,
}: {
  title: string;
  options: FacetOption[];
  selected: string;
  onSelect: (val: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-xs">
      <legend className="font-label text-label-sm uppercase text-secondary-text mb-micro">
        {title}
      </legend>
      <div className="flex flex-wrap gap-xs">
        {options.map((opt) => (
          <FilterChip
            key={opt.value}
            active={selected === opt.value}
            onClick={() => onSelect(opt.value)}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span className="opacity-80 tabular-nums">({opt.count})</span>
            )}
          </FilterChip>
        ))}
      </div>
    </fieldset>
  );
}

export function ActiveFilterChips({
  chips,
  onClearAll,
}: {
  chips: Array<{ key: string; label: string; onRemove: () => void }>;
  onClearAll?: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-xs">
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          onClick={c.onRemove}
          aria-label={`Remove filter ${c.label}`}
          className="min-h-[36px] px-sm rounded-full bg-purple-light text-purple-deep font-label text-label-sm inline-flex items-center gap-micro hover:bg-electric-purple hover:text-card-surface transition-colors"
        >
          <span>{c.label}</span>
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            close
          </span>
        </button>
      ))}
      {onClearAll && chips.length > 1 && (
        <button
          type="button"
          onClick={onClearAll}
          className="min-h-[36px] px-xs font-label text-label-sm text-secondary-text underline hover:text-main-text"
        >
          Clear all
        </button>
      )}
    </div>
  );
}

export function SortSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (next: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="inline-flex items-center gap-xs">
      <span className="font-label text-label-sm uppercase text-secondary-text">Sort</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-[44px] px-sm rounded-md border border-border-line bg-card-surface font-label text-label-md text-main-text focus:border-electric-purple"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PaginationBar({
  page,
  totalPages,
  onPageChange,
  loading = false,
}: {
  page: number;
  totalPages: number;
  onPageChange: (next: number) => void;
  loading?: boolean;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-sm pt-sm">
      <button
        type="button"
        disabled={loading || page <= 1}
        onClick={() => onPageChange(page - 1)}
        className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface font-label text-label-md disabled:opacity-50"
      >
        Previous
      </button>
      <span className="font-label text-label-md text-secondary-text tabular-nums">
        Page {page} of {totalPages}
      </span>
      <button
        type="button"
        disabled={loading || page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        className="min-h-[44px] px-md rounded-md border border-border-line bg-card-surface font-label text-label-md disabled:opacity-50"
      >
        Next
      </button>
    </nav>
  );
}

export function StickyMobileCta({
  priceInr,
  priceSubtitle = 'incl. fees & GST',
  ctaLabel = 'Book Tickets',
  onAction,
  disabled = false,
  withBottomNavOffset = false,
}: {
  priceInr: number;
  priceSubtitle?: string;
  ctaLabel?: string;
  onAction: () => void;
  disabled?: boolean;
  withBottomNavOffset?: boolean;
}) {
  return (
    <div
      className={`lg:hidden fixed inset-x-0 z-30 bg-card-surface border-t border-border-line px-sm py-xs shadow-lg flex items-center justify-between gap-sm ${
        withBottomNavOffset ? 'bottom-[57px]' : 'bottom-0'
      }`}
    >
      <div className="min-w-0">
        <p className="font-price text-price-lg text-main-text tabular-nums leading-tight">
          {priceInr === 0 ? 'Free Entry' : formatInr(priceInr)}
        </p>
        <p className="font-body text-caption text-secondary-text truncate">{priceSubtitle}</p>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={onAction}
        className="min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95 disabled:opacity-50 shrink-0"
      >
        {ctaLabel}
      </button>
    </div>
  );
}
