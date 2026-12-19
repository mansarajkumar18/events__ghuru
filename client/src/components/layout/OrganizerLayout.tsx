import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';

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
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="bg-page-bg text-main-text font-body min-h-screen flex">
      {/* LEFT SIDEBAR */}
      <aside
        className={`${
          mobileOpen ? 'fixed inset-y-0 left-0 z-50 flex' : 'hidden lg:flex'
        } w-64 shrink-0 bg-deep-navy text-card-surface flex-col justify-between p-md min-h-screen border-r border-navy-surface`}
      >
        <div className="flex flex-col gap-lg">
          <div className="flex items-center justify-between">
            <Link to="/organizer/dashboard" className="flex items-center gap-xs">
              <span className="w-9 h-9 rounded-sm bg-electric-purple text-card-surface inline-flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">confirmation_number</span>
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
              onClick={() => setMobileOpen(false)}
              className="lg:hidden text-purple-light"
            >
              <span className="material-symbols-outlined">close</span>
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
                <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>

        <Link
          to="/"
          className="min-h-[44px] px-sm rounded-md bg-navy-surface text-purple-light hover:text-card-surface font-label text-label-md flex items-center gap-xs"
        >
          <span className="material-symbols-outlined text-[18px]">storefront</span>
          Customer Marketplace
        </Link>
      </aside>

      {/* MAIN AREA */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-card-surface border-b border-border-line h-[72px] px-md flex items-center justify-between gap-sm sticky top-0 z-30">
          <div className="flex items-center gap-sm flex-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden w-[44px] h-[44px] rounded-md bg-page-bg border border-border-line inline-flex items-center justify-center"
            >
              <span className="material-symbols-outlined">menu</span>
            </button>
            <div className="flex items-center gap-xs flex-1 max-w-md bg-page-bg border border-border-line rounded-md px-sm h-[44px]">
              <span className="material-symbols-outlined text-[20px] text-muted-text">search</span>
              <input
                type="search"
                placeholder="Search events, bookings, payouts..."
                className="w-full border-0 bg-transparent text-body-md focus:outline-none p-0"
              />
            </div>
          </div>
          <div className="flex items-center gap-sm">
            <Link
              to="/notifications"
              aria-label="Notifications"
              className="w-[44px] h-[44px] rounded-full bg-page-bg border border-border-line inline-flex items-center justify-center"
            >
              <span className="material-symbols-outlined text-[20px]">notifications</span>
            </Link>
            <Link
              to="/organizer/create-event"
              className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-lg inline-flex items-center gap-micro hover:brightness-110 transition"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              Create Event
            </Link>
          </div>
        </header>

        <main className="flex-1 p-md md:p-lg max-w-container-max w-full mx-auto flex flex-col gap-lg">
          {children}
        </main>
      </div>
    </div>
  );
}
