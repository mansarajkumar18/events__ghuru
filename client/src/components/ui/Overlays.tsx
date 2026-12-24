import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

export function Drawer({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-deep-navy/60 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-card-surface h-full overflow-y-auto shadow-lg border-l border-border-line flex flex-col eg-drawer-enter">
        <div className="sticky top-0 z-10 bg-deep-navy text-card-surface px-md py-sm flex items-center justify-between gap-sm">
          <div className="min-w-0">
            <h2 className="font-headline text-title-md truncate">{title}</h2>
            {subtitle && <p className="font-body text-caption text-purple-light truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="min-h-[44px] min-w-[44px] px-sm rounded-md bg-card-surface/10 hover:bg-card-surface/20 font-label text-label-md inline-flex items-center justify-center"
          >
            Close
          </button>
        </div>
        <div className="p-md flex-1">{children}</div>
      </div>
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-deep-navy/60 flex items-center justify-center p-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-card-surface border border-border-line rounded-lg shadow-lg overflow-hidden eg-page-enter">
        <div className="px-md py-sm border-b border-border-line flex items-center justify-between gap-sm">
          <h2 className="font-headline text-title-md text-main-text">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="min-h-[44px] min-w-[44px] rounded-md hover:bg-page-bg inline-flex items-center justify-center text-secondary-text"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
          </button>
        </div>
        <div className="p-md">{children}</div>
      </div>
    </div>
  );
}

export function ToastBanner({
  tone = 'info',
  message,
  onDismiss,
}: {
  tone?: 'success' | 'info' | 'warning' | 'error';
  message: string;
  onDismiss?: () => void;
}) {
  const styles = {
    success: 'bg-success/15 border-success/30 text-main-text',
    info: 'bg-info/15 border-info/30 text-main-text',
    warning: 'bg-warning/15 border-warning/30 text-main-text',
    error: 'bg-error/15 border-error/30 text-error',
  };
  const icon = {
    success: 'check_circle',
    info: 'info',
    warning: 'warning',
    error: 'error',
  }[tone];

  return (
    <div
      role="status"
      className={`p-sm rounded-md border flex items-center justify-between gap-sm shadow-sm ${styles[tone]}`}
    >
      <div className="flex items-center gap-xs">
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
          {icon}
        </span>
        <span className="font-body text-body-sm">{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded hover:bg-page-bg/60"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
        </button>
      )}
    </div>
  );
}

export interface CommandItem {
  id: string;
  label: string;
  category: string;
  to: string;
  shortcut?: string;
}

export function CommandPalette({
  open,
  onClose,
  items,
}: {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
}) {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = items.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-deep-navy/60 flex items-start justify-center pt-[12vh] p-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-card-surface border border-border-line rounded-lg shadow-lg overflow-hidden eg-page-enter">
        <div className="p-sm border-b border-border-line flex items-center gap-xs">
          <span className="material-symbols-outlined text-[20px] text-secondary-text" aria-hidden="true">
            terminal
          </span>
          <input
            autoFocus
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to Admin module or action..."
            aria-label="Filter commands"
            className="flex-1 min-h-[44px] border-0 bg-transparent text-body-md text-main-text focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="px-xs py-micro rounded bg-page-bg border border-border-line font-label text-label-sm text-secondary-text"
          >
            Esc
          </button>
        </div>
        <div className="max-h-72 overflow-y-auto divide-y divide-border-line">
          {filtered.length === 0 ? (
            <p className="p-md text-center font-body text-body-sm text-secondary-text">
              No matching command found.
            </p>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  navigate(item.to);
                  onClose();
                }}
                className="w-full min-h-[48px] px-md py-xs text-left flex items-center justify-between gap-sm hover:bg-purple-light/50 transition-colors"
              >
                <div>
                  <p className="font-label text-label-md text-main-text">{item.label}</p>
                  <p className="font-body text-caption text-secondary-text">{item.category}</p>
                </div>
                {item.shortcut && (
                  <span className="px-xs py-micro rounded bg-page-bg border border-border-line font-label text-label-sm text-secondary-text">
                    {item.shortcut}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
