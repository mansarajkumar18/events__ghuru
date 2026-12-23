import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

const ORG_NAV = [
  { to: '/organizer/dashboard', icon: 'dashboard', label: 'Dashboard' },
  { to: '/organizer/create-event', icon: 'add_circle', label: 'Create Event' },
  { to: '/organizer/pricing', icon: 'sell', label: 'Tickets & Pricing' },
  { to: '/organizer/attendees', icon: 'group', label: 'Attendees' },
  { to: '/organizer/scanner', icon: 'qr_code_scanner', label: 'QR Scanner' },
  { to: '/organizer/payouts', icon: 'account_balance', label: 'Refunds & Payouts' },
  { to: '/organizer/kyc', icon: 'verified_user', label: 'Verification (KYC)' },
];

export function OrganizerLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    navigate(q ? `/organizer/attendees?q=${encodeURIComponent(q)}` : '/organizer/attendees');
  };

  return (
    <div className="bg-page-bg text-main-text font-body min-h-screen flex">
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

      {/* LEFT SIDEBAR */}
      <aside
        className={`${
          mobileOpen ? 'fixed inset-y-0 left-0 z-50 flex' : 'hidden lg:flex'
        } w-64 shrink-0 bg-deep-navy text-card-surface flex-col justify-between p-md min-h-screen border-r border-navy-surface`}
      >
        <div className="flex flex-col gap-lg">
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
              className="lg:hidden text-purple-light w-10 h-10 inline-flex items-center justify-center"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                close
              </span>
            </button>
          </div>

          <nav aria-label="Organizer navigation" className="flex flex-col gap-micro">
            {ORG_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center gap-xs transition-colors ${
                    isActive
                      ? 'bg-electric-purple text-card-surface'
                      : 'text-purple-light hover:bg-navy-surface'
                  }`
                }
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  {item.icon}
                </span>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex flex-col gap-xs pt-md border-t border-navy-surface">
          {user && (
            <div className="px-xs pb-xs">
              <p className="font-label text-label-md text-card-surface truncate">{user.name}</p>
              <p className="font-body text-label-sm text-purple-light truncate">{user.email}</p>
            </div>
          )}
          {user && (
            <Link
              to={`/organizers/${user.id}`}
              className="min-h-[40px] px-sm rounded-md bg-navy-surface/80 text-purple-light hover:text-card-surface font-label text-label-md flex items-center gap-xs"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                public
              </span>
              Public Organizer Page
            </Link>
          )}
          <Link
            to="/"
            className="min-h-[40px] px-sm rounded-md bg-navy-surface text-purple-light hover:text-card-surface font-label text-label-md flex items-center gap-xs"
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
            className="min-h-[40px] px-sm rounded-md text-purple-light hover:text-card-surface hover:bg-navy-surface font-label text-label-md flex items-center gap-xs text-left"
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
        <header className="bg-card-surface border-b border-border-line h-[68px] sm:h-[72px] px-sm md:px-md flex items-center justify-between gap-xs sm:gap-sm sticky top-0 z-30">
          <div className="flex items-center gap-xs sm:gap-sm flex-1 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden w-[42px] h-[42px] rounded-md bg-page-bg border border-border-line inline-flex items-center justify-center shrink-0"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                menu
              </span>
            </button>
            <form
              onSubmit={handleSearch}
              className="flex items-center gap-xs flex-1 max-w-md bg-page-bg border border-border-line rounded-md px-sm h-[42px] min-w-0"
            >
              <span className="material-symbols-outlined text-[20px] text-muted-text shrink-0" aria-hidden="true">
                search
              </span>
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search attendees or bookings..."
                aria-label="Search attendees or bookings"
                className="w-full min-w-0 border-0 bg-transparent text-body-md focus:outline-none p-0"
              />
            </form>
          </div>
          <div className="flex items-center gap-xs sm:gap-sm shrink-0">
            <Link
              to="/notifications"
              aria-label="Notifications"
              className="hidden sm:inline-flex w-[42px] h-[42px] rounded-full bg-page-bg border border-border-line items-center justify-center shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                notifications
              </span>
            </Link>
            <Link
              to="/organizer/create-event"
              className="min-h-[42px] px-sm md:px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md md:text-label-lg inline-flex items-center gap-micro hover:brightness-110 transition whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                add
              </span>
              <span className="hidden sm:inline">Create Event</span>
              <span className="sm:hidden">New</span>
            </Link>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 p-sm sm:p-md md:p-lg max-w-container-max w-full mx-auto flex flex-col gap-lg outline-none">
          {children}
        </main>
      </div>
    </div>
  );
}
