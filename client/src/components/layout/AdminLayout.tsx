import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { CommandPalette, type CommandItem } from '../ui/Overlays';

const ADMIN_NAV = [
  { to: '/admin/dashboard', icon: 'dashboard', label: 'Dashboard', perm: 'VIEW_DASHBOARD' },
  { to: '/admin/approvals', icon: 'fact_check', label: 'Approvals', perm: 'APPROVE_EVENTS', queueTypes: ['EVENT_APPROVAL'] },
  { to: '/admin/moderation', icon: 'shield', label: 'Moderation', perm: 'MODERATE_CONTENT', queueTypes: ['MODERATION_REPORT', 'FLAGGED_REVIEW'] },
  { to: '/admin/users', icon: 'group', label: 'Users', perm: 'MANAGE_USERS' },
  { to: '/admin/organizers', icon: 'storefront', label: 'Organizers', perm: 'REVIEW_KYC', queueTypes: ['ORGANIZER_KYC'] },
  { to: '/admin/payments', icon: 'payments', label: 'Payments', perm: 'VIEW_PAYMENTS', queueTypes: ['PAYMENT_FAILURE', 'WEBHOOK_FAILURE', 'PAYMENT_RECONCILIATION_MISMATCH'] },
  { to: '/admin/refunds', icon: 'currency_rupee', label: 'Refunds', perm: 'PROCESS_REFUNDS', queueTypes: ['REFUND_PENDING', 'REFUND_FAILED'] },
  { to: '/admin/analytics', icon: 'monitoring', label: 'Analytics', perm: 'VIEW_DASHBOARD' },
  { to: '/admin/settings', icon: 'settings', label: 'Settings', perm: 'MANAGE_SETTINGS' },
];

const EXTRA_COMMANDS: CommandItem[] = [
  { id: 'cmd-payouts', label: 'Payouts & Settlement Ledger', category: 'Finance', to: '/admin/payouts' },
  { id: 'cmd-reports', label: 'Reports Builder & Schedules', category: 'Analytics', to: '/admin/reports' },
  { id: 'cmd-security', label: 'Security, 2FA & Audit Logs', category: 'Security', to: '/admin/security?tab=audit' },
  { id: 'cmd-gallery', label: 'Design System Gallery', category: 'Internal', to: '/design-system' },
];

interface AdminNotifResponse {
  notifications: Array<{
    _id: string;
    title: string;
    message: string;
    link: string;
    read: boolean;
    createdAt: string;
  }>;
  anomalies: Array<{
    id: string;
    severity: 'WARNING' | 'CRITICAL';
    title: string;
    detail: string;
    href: string;
  }>;
}

interface QueueBadgeItem {
  type: string;
  count: number;
  severity: string;
}

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [notifData, setNotifData] = useState<AdminNotifResponse>({ notifications: [], anomalies: [] });
  const [queueBadges, setQueueBadges] = useState<QueueBadgeItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!user || user.role !== 'ADMIN') return;
    apiFetch<AdminNotifResponse>('/admin/notifications')
      .then(setNotifData)
      .catch(() => {});
    apiFetch<{ items: QueueBadgeItem[] }>('/admin/dashboard/action-queue')
      .then((res) => setQueueBadges(res.items || []))
      .catch(() => {});
  }, [user?.id]);

  const unreadCount =
    notifData.anomalies.length + notifData.notifications.filter((n) => !n.read).length;

  const markRead = async (id: string) => {
    await apiFetch(`/admin/notifications/${id}/read`, { method: 'PATCH' }).catch(() => {});
    setNotifData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n._id === id ? { ...n, read: true } : n)),
    }));
  };

  const countForNav = (types?: string[]) => {
    if (!types) return 0;
    return queueBadges
      .filter((q) => types.includes(q.type))
      .reduce((sum, q) => sum + (q.count || 0), 0);
  };

  const visibleNav = ADMIN_NAV.filter((item) => {
    if (!user) return true;
    if (user.adminSubRole === 'SUPER_ADMIN') return true;
    const perms = user.permissions || [];
    return perms.includes('*') || perms.includes(item.perm);
  });

  const commandItems: CommandItem[] = [
    ...visibleNav.map((n) => ({
      id: `nav-${n.to}`,
      label: n.label,
      category: 'Admin Cockpit',
      to: n.to,
    })),
    ...EXTRA_COMMANDS,
  ];

  return (
    <div
      data-role-theme="admin"
      className="bg-page-bg text-main-text font-body text-body-sm min-h-screen flex overflow-x-hidden"
    >
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-md focus:py-xs focus:rounded-md focus:bg-electric-purple focus:text-card-surface focus:font-label"
      >
        Skip to cockpit content
      </a>

      {/* LEFT SIDEBAR — Calm Cockpit Temperature */}
      <aside
        className={`${
          mobileOpen ? 'fixed inset-y-0 left-0 z-50 flex' : 'hidden lg:flex'
        } w-64 shrink-0 bg-deep-navy text-card-surface flex-col justify-between p-md min-h-screen border-r border-navy-surface`}
      >
        <div className="flex flex-col gap-lg">
          <div className="flex items-center justify-between">
            <Link to="/admin/dashboard" className="flex items-center gap-xs">
              <span className="w-9 h-9 rounded-sm bg-electric-purple text-card-surface inline-flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  admin_panel_settings
                </span>
              </span>
              <div>
                <span className="font-headline text-title-md text-card-surface block leading-none">
                  Event Ghuru
                </span>
                <span className="font-label text-label-sm uppercase text-purple-light">
                  Admin Control
                </span>
              </div>
            </Link>
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden text-purple-light min-w-[44px] min-h-[44px] inline-flex items-center justify-center"
            >
              <span className="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
          </div>

          <nav aria-label="Admin navigation" className="flex flex-col gap-micro">
            {visibleNav.map((item) => {
              const qCount = countForNav(item.queueTypes);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center justify-between gap-xs transition-colors ${
                      isActive
                        ? 'bg-electric-purple text-card-surface shadow-sm'
                        : 'text-purple-light hover:bg-navy-surface'
                    }`
                  }
                >
                  <span className="flex items-center gap-xs min-w-0">
                    <span className="material-symbols-outlined text-[20px] shrink-0" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {qCount > 0 && (
                    <span className="px-xs py-micro rounded-full bg-warning/20 text-card-surface border border-warning/40 font-label text-label-sm tabular-nums shrink-0">
                      {qCount}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col gap-xs pt-md border-t border-navy-surface">
          <Link
            to="/"
            className="min-h-[44px] px-sm rounded-md bg-navy-surface text-purple-light hover:text-card-surface font-label text-label-md flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">storefront</span>
            Marketplace
          </Link>
          <Link
            to="/admin/login"
            onClick={logout}
            className="min-h-[44px] px-sm rounded-md bg-navy-surface text-purple-light hover:text-card-surface font-label text-label-md flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">logout</span>
            Sign Out (2FA)
          </Link>
        </div>
      </aside>

      {/* MAIN AREA */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-card-surface border-b border-border-line h-[72px] px-sm md:px-md flex items-center justify-between gap-sm sticky top-0 z-30">
          <div className="flex items-center gap-xs sm:gap-sm flex-1 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden w-[44px] h-[44px] rounded-md bg-page-bg border border-border-line inline-flex items-center justify-center shrink-0"
            >
              <span className="material-symbols-outlined" aria-hidden="true">menu</span>
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (searchQuery.trim()) {
                  navigate(`/admin/users?q=${encodeURIComponent(searchQuery.trim())}`);
                }
              }}
              className="flex items-center gap-xs flex-1 max-w-md bg-page-bg border border-border-line rounded-md px-sm h-[44px] min-w-0"
            >
              <span className="material-symbols-outlined text-[20px] text-secondary-text shrink-0" aria-hidden="true">
                search
              </span>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search users, emails, cities..."
                aria-label="Search platform users"
                className="w-full min-w-0 border-0 bg-transparent text-body-sm focus:outline-none p-0"
              />
            </form>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Open command palette"
              className="hidden md:inline-flex min-h-[44px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-sm text-secondary-text items-center gap-xs hover:border-electric-purple shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">terminal</span>
              <span>Quick Jump</span>
              <span className="px-xs py-micro rounded bg-card-surface border border-border-line">Ctrl+K</span>
            </button>
          </div>

          <div className="flex items-center gap-xs sm:gap-sm shrink-0">
            <div className="relative">
              <button
                type="button"
                aria-label="Admin notifications and alerts"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative w-[44px] h-[44px] rounded-full bg-page-bg border border-border-line inline-flex items-center justify-center hover:border-electric-purple"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">notifications</span>
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-vibrant-orange text-deep-navy font-label text-label-sm flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-xs w-80 max-w-[90vw] bg-card-surface border border-border-line rounded-lg shadow-lg p-sm z-50 flex flex-col gap-xs">
                  <div className="flex items-center justify-between px-xs pb-xs border-b border-border-line">
                    <span className="font-headline text-label-lg text-main-text">
                      Admin Alerts &amp; Notices
                    </span>
                    <button
                      type="button"
                      aria-label="Close notifications"
                      onClick={() => setNotifOpen(false)}
                      className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-secondary-text hover:text-main-text"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
                    </button>
                  </div>

                  {notifData.anomalies.length === 0 && notifData.notifications.length === 0 ? (
                    <p className="font-body text-label-md text-secondary-text p-sm text-center">
                      No active alerts right now.
                    </p>
                  ) : (
                    <div className="max-h-80 overflow-y-auto flex flex-col gap-xs">
                      {notifData.anomalies.map((a) => (
                        <Link
                          key={a.id}
                          to={a.href}
                          onClick={() => setNotifOpen(false)}
                          className={`p-xs rounded-md border text-left ${
                            a.severity === 'CRITICAL'
                              ? 'bg-error/10 border-error/30'
                              : 'bg-warning/10 border-warning/30'
                          }`}
                        >
                          <p className="font-label text-label-md text-main-text">{a.title}</p>
                          <p className="font-body text-caption text-secondary-text">{a.detail}</p>
                        </Link>
                      ))}
                      {notifData.notifications.map((n) => (
                        <div
                          key={n._id}
                          className={`p-xs rounded-md border ${
                            n.read
                              ? 'bg-page-bg border-border-line'
                              : 'bg-purple-light/40 border-electric-purple/30'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-xs">
                            <Link
                              to={n.link || '/admin/dashboard'}
                              onClick={() => setNotifOpen(false)}
                              className="font-label text-label-md text-main-text hover:underline"
                            >
                              {n.title}
                            </Link>
                            {!n.read && (
                              <button
                                type="button"
                                onClick={() => markRead(n._id)}
                                className="font-label text-label-sm text-purple-deep shrink-0"
                              >
                                Read
                              </button>
                            )}
                          </div>
                          <p className="font-body text-caption text-secondary-text">{n.message}</p>
                          <p className="font-label text-label-sm text-secondary-text tabular-nums">
                            {formatDateTime(n.createdAt)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  <Link
                    to="/admin/security?tab=notifications"
                    onClick={() => setNotifOpen(false)}
                    className="text-center font-label text-label-sm text-purple-deep pt-xs border-t border-border-line hover:underline min-h-[36px] inline-flex items-center justify-center"
                  >
                    Open Full Notification Centre &amp; Health
                  </Link>
                </div>
              )}
            </div>

            <Link
              to="/admin/security?tab=audit"
              className="hidden sm:inline-flex min-h-[44px] items-center gap-micro px-sm rounded-md bg-page-bg border border-border-line font-label text-label-sm text-main-text hover:border-electric-purple whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">security</span>
              Audit &amp; Health
            </Link>

            <Link
              to="/admin/security?tab=profile"
              className="min-h-[44px] flex items-center gap-xs pl-xs border-l border-border-line hover:opacity-80 shrink-0"
            >
              <span className="w-9 h-9 rounded-full bg-deep-navy text-card-surface font-label text-label-sm inline-flex items-center justify-center">
                {user?.name ? user.name.slice(0, 2).toUpperCase() : 'AD'}
              </span>
              <div className="hidden md:block">
                <p className="font-label text-label-md text-main-text leading-none">
                  {user?.name || 'Admin Session'}
                </p>
                <p className="font-label text-label-sm text-secondary-text">
                  {user ? user.adminSubRole || user.role : 'Not signed in'}
                </p>
              </div>
            </Link>
          </div>
        </header>

        <main
          id="admin-main"
          tabIndex={-1}
          className="flex-1 p-sm md:p-lg max-w-container-max w-full mx-auto flex flex-col gap-lg min-w-0 outline-none"
        >
          {children}
        </main>
      </div>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} items={commandItems} />
    </div>
  );
}
