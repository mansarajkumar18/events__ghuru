import React, { useId, useState } from 'react';
import { Link } from 'react-router-dom';

/**
 * Event Ghuru UI Primitives
 * Vibrant Orange (var(--eg-orange)) is reserved strictly for Book / Pay conversion CTAs (`variant="book"`).
 */
export type ButtonVariant = 'book' | 'primary' | 'navy' | 'secondary' | 'ghost' | 'danger';

const BTN_STYLES: Record<ButtonVariant, string> = {
  book: 'bg-vibrant-orange text-deep-navy hover:brightness-95 shadow-sm',
  primary: 'bg-electric-purple text-card-surface hover:bg-purple-deep shadow-sm',
  navy: 'bg-deep-navy text-card-surface hover:bg-navy-surface shadow-sm',
  secondary: 'bg-card-surface text-main-text border border-border-line hover:border-electric-purple',
  ghost: 'bg-transparent text-main-text hover:bg-purple-light',
  danger: 'bg-error/15 text-error border border-error/30 hover:bg-error/25',
};

export function Button({
  variant = 'navy',
  size = 'md',
  loading = false,
  className = '',
  children,
  disabled,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}) {
  const height =
    size === 'lg' ? 'min-h-[48px] px-lg' : size === 'sm' ? 'min-h-[44px] px-sm' : 'min-h-[44px] px-md';
  return (
    <button
      {...props}
      disabled={Boolean(disabled || loading)}
      aria-busy={loading || undefined}
      className={`${height} rounded-md font-label text-label-lg inline-flex items-center justify-center gap-xs transition-all duration-150 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 whitespace-nowrap ${BTN_STYLES[variant]} ${className}`}
    >
      {loading && (
        <span
          className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin"
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  );
}

export function ButtonLink({
  to,
  variant = 'navy',
  size = 'md',
  className = '',
  children,
}: {
  to: string;
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  children: React.ReactNode;
}) {
  const height =
    size === 'lg' ? 'min-h-[48px] px-lg' : size === 'sm' ? 'min-h-[44px] px-sm' : 'min-h-[44px] px-md';
  return (
    <Link
      to={to}
      className={`${height} rounded-md font-label text-label-lg inline-flex items-center justify-center gap-xs transition-all duration-150 active:scale-[0.98] whitespace-nowrap ${BTN_STYLES[variant]} ${className}`}
    >
      {children}
    </Link>
  );
}

export function FilterChip({
  active,
  disabled,
  onClick,
  icon,
  tone = 'light',
  children,
  className = '',
}: {
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  icon?: string;
  tone?: 'light' | 'dark';
  children: React.ReactNode;
  className?: string;
}) {
  const style =
    tone === 'dark'
      ? active
        ? 'bg-card-surface text-deep-navy border-card-surface'
        : 'bg-card-surface/15 text-card-surface border-card-surface/20 hover:bg-card-surface/25'
      : active
        ? 'bg-deep-navy text-card-surface border-deep-navy'
        : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple';

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[44px] px-sm rounded-full font-label text-label-md inline-flex items-center gap-micro border transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${style} ${className}`}
    >
      {icon && (
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          {icon}
        </span>
      )}
      {children}
    </button>
  );
}

export const MoodChip = FilterChip;

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`bg-card-surface border border-border-line rounded-lg shadow-md ${className}`}
    >
      {children}
    </div>
  );
}

export function FieldLabel({
  label,
  required,
  helpText,
  error,
  children,
  className = '',
}: {
  label: string;
  required?: boolean;
  helpText?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`flex flex-col gap-micro ${className}`}>
      <span className="font-label text-label-md text-main-text">
        {label} {required && <span className="text-error">*</span>}
      </span>
      {children}
      {error ? (
        <span className="font-body text-caption text-error" role="alert">
          {error}
        </span>
      ) : helpText ? (
        <span className="font-body text-caption text-caption-text">{helpText}</span>
      ) : null}
    </label>
  );
}

export const FormField = FieldLabel;

export const INPUT_CLASS =
  'w-full min-h-[44px] px-sm rounded-md border border-border-line bg-card-surface text-body-md text-main-text placeholder:text-caption-text focus:border-electric-purple disabled:opacity-60 disabled:bg-page-bg transition-colors';

export function Tooltip({
  content,
  position = 'top',
  children,
  className = '',
}: {
  content: string;
  position?: 'top' | 'bottom';
  children: React.ReactElement;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();
  const placementClass =
    position === 'bottom' ? 'top-full mt-micro left-1/2 -translate-x-1/2' : 'bottom-full mb-micro left-1/2 -translate-x-1/2';

  return (
    <span
      className={`relative inline-flex ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      {React.cloneElement(children as React.ReactElement<{ 'aria-describedby'?: string }>, {
        'aria-describedby': open ? tooltipId : undefined,
      })}
      {open && (
        <span
          id={tooltipId}
          role="tooltip"
          className={`pointer-events-none absolute z-50 w-max max-w-[240px] px-sm py-micro rounded-sm bg-deep-navy text-card-surface border border-navy-surface shadow-md font-body text-label-sm leading-snug ${placementClass}`}
        >
          {content}
        </span>
      )}
    </span>
  );
}
