import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

const ADMIN_NAV = [
  { to: '/admin/dashboard', icon: 'dashboard', label: 'Dashboard' },
  { to: '/admin/approvals', icon: 'fact_check', label: 'Approvals' },
  { to: '/admin/moderation', icon: 'shield', label: 'Moderation' },
  { to: '/admin/users', icon: 'group', label: 'Users' },
  { to: '/admin/organizers', icon: 'storefront', label: 'Organizers' },
  { to: '/admin/payments', icon: 'payments', label: 'Payments' },
  { to: '/admin/refunds', icon: 'currency_rupee', label: 'Refunds' },
  { to: '/admin/analytics', icon: 'monitoring', label: 'Analytics' },
  { to: '/admin/settings', icon: 'settings', label: 'Settings' },
];

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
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
            <Link to="/admin/dashboard" className="flex items-center gap-xs">
              <span className="w-9 h-9 rounded-sm bg-electric-purple text-card-surface inline-flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">admin_panel_settings</span>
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
              onClick={() => setMobileOpen(false)}
              className="lg:hidden text-purple-light"
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>

          <nav aria-label="Admin navigation" className="flex flex-col gap-micro">
            {ADMIN_NAV.map((item) => (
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

        <div className="flex flex-col gap-xs">
          <Link
            to="/"
            className="min-h-[44px] px-sm rounded-md bg-navy-surface text-purple-light hover:text-card-surface font-label text-label-md flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]">storefront</span>
            Marketplace
          </Link>
          <Link
            to="/admin/login"
            onClick={logout}
            className="min-h-[44px] px-sm rounded-md bg-navy-surface text-purple-light hover:text-card-surface font-label text-label-md flex items-center gap-xs"
          >
            <span className="material-symbols-outlined text-[18px]">logout</span>
            Sign Out (2FA)
          </Link>
        </div>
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
                placeholder="Search events, users, txn IDs, organizers..."
                className="w-full border-0 bg-transparent text-body-md focus:outline-none p-0"
              />
            </div>
          </div>
          <div className="flex items-center gap-sm">
            <span className="hidden sm:inline-flex items-center gap-micro px-sm py-micro rounded-full bg-success/15 text-main-text font-label text-label-sm">
              <span className="w-2 h-2 rounded-full bg-success" />
              PROD • IN-SOUTH-1
            </span>
            <Link
              to="/admin/approvals"
              className="w-[44px] h-[44px] rounded-full bg-page-bg border border-border-line inline-flex items-center justify-center"
            >
              <span className="material-symbols-outlined text-[20px]">notifications</span>
            </Link>
            <div className="flex items-center gap-xs pl-xs border-l border-border-line">
              <span className="w-9 h-9 rounded-full bg-deep-navy text-card-surface font-label text-label-sm inline-flex items-center justify-center">
                {user?.name?.slice(0, 2).toUpperCase() || 'AR'}
              </span>
              <div className="hidden md:block">
                <p className="font-label text-label-md text-main-text leading-none">
                  {user?.name || 'Ananya Rao'}
                </p>
                <p className="font-label text-label-sm text-muted-text">Super Admin</p>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-md md:p-lg max-w-container-max w-full mx-auto flex flex-col gap-lg">
          {children}
        </main>
      </div>
    </div>
  );
}
