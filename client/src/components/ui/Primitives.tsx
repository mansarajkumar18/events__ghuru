import React from 'react';
import { Link } from 'react-router-dom';

/**
 * Event Ghuru UI Primitives
 * Design Rule: Vibrant Orange (#FF6B1A) is reserved strictly for Book / Pay conversion CTAs (`variant="book"`).
 */
export type ButtonVariant = 'book' | 'primary' | 'navy' | 'secondary' | 'ghost' | 'danger';

const BTN_STYLES: Record<ButtonVariant, string> = {
  book: 'bg-vibrant-orange text-deep-navy hover:brightness-95 shadow-sm',
  primary: 'bg-electric-purple text-card-surface hover:brightness-110 shadow-sm',
  navy: 'bg-deep-navy text-card-surface hover:bg-navy-surface',
  secondary: 'bg-card-surface text-main-text border border-border-line hover:border-electric-purple/50',
  ghost: 'bg-transparent text-main-text hover:bg-purple-light/60',
  danger: 'bg-error/15 text-error border border-error/30 hover:bg-error/25',
};

export function Button({
  variant = 'navy',
  size = 'md',
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'md' | 'lg';
}) {
  const height = size === 'lg' ? 'min-h-[48px] px-lg' : 'min-h-[44px] px-md';
  return (
    <button
      {...props}
      className={`${height} rounded-md font-label text-label-lg inline-flex items-center justify-center gap-xs transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed ${BTN_STYLES[variant]} ${className}`}
    >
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
  size?: 'md' | 'lg';
  className?: string;
  children: React.ReactNode;
}) {
  const height = size === 'lg' ? 'min-h-[48px] px-lg' : 'min-h-[44px] px-md';
  return (
    <Link
      to={to}
      className={`${height} rounded-md font-label text-label-lg inline-flex items-center justify-center gap-xs transition-all duration-150 ${BTN_STYLES[variant]} ${className}`}
    >
      {children}
    </Link>
  );
}

export function FilterChip({
  active,
  onClick,
  children,
  className = '',
}: {
  active?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[44px] px-sm rounded-full font-label text-label-md inline-flex items-center gap-micro border transition-colors ${
        active
          ? 'bg-deep-navy text-card-surface border-deep-navy'
          : 'bg-card-surface text-main-text border-border-line hover:border-electric-purple/50'
      } ${className}`}
    >
      {children}
    </button>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`bg-card-surface border border-border-line rounded-lg shadow-[0_8px_30px_rgba(11,16,38,0.06)] ${className}`}
    >
      {children}
    </div>
  );
}

export function FieldLabel({
  label,
  required,
  children,
  className = '',
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`flex flex-col gap-micro ${className}`}>
      <span className="font-label text-label-md text-main-text">
        {label} {required && <span className="text-error">*</span>}
      </span>
      {children}
    </label>
  );
}

export const INPUT_CLASS =
  'w-full min-h-[48px] px-sm rounded-md border border-border-line bg-card-surface text-body-md text-main-text placeholder:text-muted-text focus:border-electric-purple transition-colors';
