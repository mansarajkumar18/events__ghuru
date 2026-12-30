import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/api';

const ORG_NAV = [
  { to: '/organizer/dashboard', icon: 'dashboard', label: 'Dashboard' },
  { to: '/organizer/create-event', icon: 'add_circle', label: 'Create Event', badgeKey: 'pendingApprovalCount' as const },
  { to: '/organizer/pricing', icon: 'sell', label: 'Tickets & Pricing' },
  { to: '/organizer/pricing-advisor', icon: 'insights', label: 'AI Pricing Advisor' },
  { to: '/organizer/insights', icon: 'analytics', label: 'AI Insights' },
  { to: '/organizer/revenue-predictor', icon: 'trending_up', label: 'AI Revenue Predictor' },
  { to: '/organizer/marketing-assistant', icon: 'rocket_launch', label: 'AI Marketing Assistant' },
  { to: '/organizer/performance-analyzer', icon: 'assessment', label: 'AI Performance Analyzer' },
  { to: '/organizer/copilot', icon: 'smart_toy', label: 'Ghuru AI Copilot' },
  { to: '/organizer/sell-out', icon: 'auto_awesome', label: 'Sell-Out Studio' },
  { to: '/organizer/content-studio', icon: 'campaign', label: 'AI Content Studio' },
  { to: '/organizer/attendees', icon: 'group', label: 'Attendees' },
  { to: '/organizer/scanner', icon: 'qr_code_scanner', label: 'QR Gate Scanner' },
  { to: '/organizer/payouts', icon: 'account_balance', label: 'Refunds & Payouts', badgeKey: 'pendingRefundsCount' as const },
  { to: '/organizer/kyc', icon: 'verified_user', label: 'Verification (KYC)' },
];

interface OrgShellSummary {
  events: Array<{ id?: string; _id?: string; title: string; status: string }>;
  kpis?: {
    pendingApprovalCount?: number;
    pendingRefundsCount?: number;
  };
}

export function OrganizerLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [summary, setSummary] = useState<OrgShellSummary>({ events: [], kpis: {} });
  const [selectedEventId, setSelectedEventId] = useState('all');

  useEffect(() => {
    if (!user || (user.role !== 'ORGANIZER' && user.role !== 'ADMIN')) return;
    apiFetch<OrgShellSummary>('/organizer/dashboard')
      .then((res) => setSummary({ events: res.events || [], kpis: res.kpis || {} }))
      .catch(() => {});
  }, [user?.id, user?.role]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    navigate(q ? `/organizer/attendees?q=${encodeURIComponent(q)}` : '/organizer/attendees');
  };

  const handleEventSwitch = (nextId: string) => {
    setSelectedEventId(nextId);
    if (nextId === 'all') {
      navigate('/organizer/dashboard');
    } else {
      navigate(`/organizer/pricing?eventId=${encodeURIComponent(nextId)}`);
    }
    setMobileOpen(false);
  };

  return (
    <div
      data-role-theme="organizer"
      className="bg-page-bg text-main-text font-body min-h-screen flex"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-md focus:py-xs focus:rounded-md focus:bg-electric-purple focus:text-card-surface focus:font-label"
      >
        Skip to main content
      </a>
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-deep-navy/50 z-40 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* LEFT SIDEBAR — Studio Temperature */}
      <aside
        className={`${
          mobileOpen ? 'fixed inset-y-0 left-0 z-50 flex' : 'hidden lg:flex'
        } w-64 shrink-0 bg-deep-navy text-card-surface flex-col justify-between p-md min-h-screen border-r border-navy-surface overflow-y-auto`}
      >
        <div className="flex flex-col gap-md">
          <div className="flex items-center justify-between">
            <Link to="/organizer/dashboard" className="flex items-center gap-xs">
              <span className="w-9 h-9 rounded-sm bg-electric-purple text-card-surface inline-flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  confirmation_number
                </span>
              </span>
              <div>
                <span className="font-headline text-title-md text-card-surface block leading-none">
                  Event Ghuru
                </span>
                <span className="font-label text-label-sm uppercase text-purple-light">
                  Organizer Studio
                </span>
              </div>
            </Link>
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden text-purple-light min-w-[44px] min-h-[44px] inline-flex items-center justify-center"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                close
              </span>
            </button>
          </div>

          {/* Studio Event Context Switcher */}
          <div className="bg-navy-surface rounded-md p-xs border border-card-surface/10">
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-sm uppercase text-purple-light">
                Event Workspace
              </span>
              <select
                aria-label="Switch organizer event"
                value={selectedEventId}
                onChange={(e) => handleEventSwitch(e.target.value)}
                className="w-full min-h-[40px] px-xs rounded-sm bg-deep-navy text-card-surface border border-card-surface/15 font-label text-label-md focus:border-electric-purple"
              >
                <option value="all">All Organizer Events ({summary.events.length})</option>
                {summary.events.map((ev) => {
                  const eid = ev.id || ev._id || '';
                  return (
                    <option key={eid} value={eid}>
                      {ev.title}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>

          <nav aria-label="Organizer navigation" className="flex flex-col gap-micro">
            {ORG_NAV.map((item) => {
              const badgeVal = item.badgeKey ? summary.kpis?.[item.badgeKey] || 0 : 0;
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
                  {badgeVal > 0 && (
                    <span className="px-xs py-micro rounded-full bg-vibrant-orange text-deep-navy font-label text-label-sm tabular-nums shrink-0">
                      {badgeVal}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col gap-xs pt-md border-t border-navy-surface">
          {user && (
            <div className="px-xs pb-xs">
              <p className="font-label text-label-md text-card-surface truncate">{user.name}</p>
              <p className="font-body text-caption text-purple-light truncate">{user.email}</p>
            </div>
          )}
          {user && (
            <Link
              to={`/organizers/${user.id}`}
              className="min-h-[44px] px-sm rounded-md bg-navy-surface/80 text-purple-light hover:text-card-surface font-label text-label-md flex items-center gap-xs"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                public
              </span>
              Public Organizer Page
            </Link>
          )}
          <Link
            to="/"
            className="min-h-[44px] px-sm rounded-md bg-navy-surface text-purple-light hover:text-card-surface font-label text-label-md flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              storefront
            </span>
            Customer Marketplace
          </Link>
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/');
            }}
            className="min-h-[44px] px-sm rounded-md text-purple-light hover:text-card-surface hover:bg-navy-surface font-label text-label-md flex items-center gap-xs text-left"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              logout
            </span>
            Sign Out
          </button>
        </div>
      </aside>

      {/* MAIN AREA */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-card-surface border-b border-border-line h-[72px] px-sm md:px-md flex items-center justify-between gap-sm sticky top-0 z-30">
          <div className="flex items-center gap-xs sm:gap-sm flex-1 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden w-[44px] h-[44px] rounded-md bg-page-bg border border-border-line inline-flex items-center justify-center shrink-0"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                menu
              </span>
            </button>
            <form
              onSubmit={handleSearch}
              className="flex items-center gap-xs flex-1 max-w-md bg-page-bg border border-border-line rounded-md px-sm h-[44px] min-w-0"
            >
              <span className="material-symbols-outlined text-[20px] text-secondary-text shrink-0" aria-hidden="true">
                search
              </span>
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search attendees or bookings..."
                aria-label="Search attendees or bookings"
                className="w-full min-w-0 border-0 bg-transparent text-body-sm focus:outline-none p-0"
              />
            </form>
          </div>
          <div className="flex items-center gap-xs sm:gap-sm shrink-0">
            <Link
              to="/notifications"
              aria-label="Notifications"
              className="hidden sm:inline-flex w-[44px] h-[44px] rounded-full bg-page-bg border border-border-line items-center justify-center shrink-0 hover:border-electric-purple"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                notifications
              </span>
            </Link>
            <Link
              to="/organizer/create-event"
              className="min-h-[44px] px-sm md:px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md md:text-label-lg inline-flex items-center gap-micro hover:bg-purple-deep transition whitespace-nowrap shrink-0 shadow-sm"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                add
              </span>
              <span className="hidden sm:inline">Create Event</span>
              <span className="sm:hidden">New</span>
            </Link>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 p-sm sm:p-md md:p-lg max-w-container-max w-full mx-auto flex flex-col gap-lg outline-none"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
