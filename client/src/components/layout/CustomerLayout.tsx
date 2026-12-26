import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useCity, CITIES } from '../../context/CityContext';
import { useCart } from '../../context/CartContext';
import { CitySelector } from '../ui/DiscoveryTiles';
import { SiteFooter } from './SiteFooter';

const DESKTOP_LINKS = [
  { to: '/explore', label: 'Explore' },
  { to: '/categories', label: 'Categories' },
  { to: '/map', label: 'Map View' },
];

export function CustomerLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { city, setCity } = useCity();
  const { ticketCount } = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [headerQuery, setHeaderQuery] = useState('');

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  // Lock background scroll & allow Escape dismissal when mobile drawer is open
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const handleHeaderSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = headerQuery.trim();
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (city && city !== 'All') params.set('city', city);
    navigate(`/search${params.toString() ? `?${params.toString()}` : ''}`);
  };

  const handleSelectCity = (nextCity: string) => {
    setCity(nextCity, { manual: true });
    if (['/explore', '/search', '/map'].includes(location.pathname)) {
      const next = new URLSearchParams(searchParams);
      next.set('city', nextCity);
      setSearchParams(next, { replace: true });
    }
  };

  const orgLink =
    user?.role === 'ORGANIZER' || user?.role === 'ADMIN'
      ? '/organizer/dashboard'
      : '/for-organizers';

  return (
    <div
      data-role-theme="customer"
      className="bg-page-bg text-main-text font-body min-h-screen flex flex-col"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-md focus:py-xs focus:rounded-md focus:bg-electric-purple focus:text-card-surface focus:font-label"
      >
        Skip to main content
      </a>

      {/* TOP NAVIGATION — premium single-row sticky header; collapses cleanly <1024px */}
      <header className="bg-deep-navy/95 backdrop-blur-md text-card-surface sticky top-0 z-40 border-b border-card-surface/10 shadow-md">
        <div
          aria-hidden="true"
          className="h-[2px] w-full bg-gradient-to-r from-transparent via-electric-purple/75 to-transparent"
        />
        <div className="max-w-container-max mx-auto px-sm md:px-md h-[68px] flex items-center justify-between gap-xs">
          <div className="flex items-center gap-xs md:gap-sm lg:gap-md min-w-0">
            <Link
              to="/"
              aria-label="Event Ghuru Home"
              className="group flex items-center gap-xs shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-purple rounded-md"
            >
              <span className="w-9 h-9 rounded-sm bg-gradient-to-br from-electric-purple to-purple-deep shadow-sm shadow-electric-purple/30 text-card-surface inline-flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none motion-reduce:transform-none">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  confirmation_number
                </span>
              </span>
              <span className="font-headline text-label-lg sm:text-title-md text-card-surface tracking-tight whitespace-nowrap sm:hidden">
                Ghuru
              </span>
              <span className="font-headline text-title-md text-card-surface tracking-tight whitespace-nowrap hidden sm:inline">
                Event Ghuru
              </span>
            </Link>

            <div className="shrink-0">
              <CitySelector
                cities={CITIES}
                value={city}
                onChange={handleSelectCity}
                variant="dark"
              />
            </div>

            <nav
              aria-label="Primary"
              className="hidden lg:flex items-center gap-micro xl:gap-xs ml-xs shrink-0"
            >
              {DESKTOP_LINKS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `font-label text-label-md whitespace-nowrap shrink-0 min-h-[44px] px-sm rounded-md inline-flex items-center transition-colors duration-150 motion-reduce:transition-none ${
                      isActive
                        ? 'bg-card-surface/10 text-card-surface underline decoration-vibrant-orange decoration-2 underline-offset-8'
                        : 'text-purple-light hover:text-card-surface hover:bg-card-surface/5'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              <Link
                to={orgLink}
                className="font-label text-label-md whitespace-nowrap shrink-0 min-h-[44px] px-sm rounded-md inline-flex items-center text-purple-light hover:text-card-surface hover:bg-card-surface/5 transition-colors duration-150 motion-reduce:transition-none"
              >
                For Organizers
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-xs shrink-0">
            {/* Desktop inline search form (>=1280px) */}
            <form
              onSubmit={handleHeaderSearch}
              role="search"
              aria-label="Search events"
              className="hidden xl:flex items-center relative w-56"
            >
              <span
                className="material-symbols-outlined text-[18px] text-purple-light/80 absolute left-3 pointer-events-none"
                aria-hidden="true"
              >
                search
              </span>
              <input
                type="search"
                value={headerQuery}
                onChange={(e) => setHeaderQuery(e.target.value)}
                placeholder="Search events, venues..."
                aria-label="Search events, venues, or artists"
                className="w-full h-[40px] pl-9 pr-3 rounded-full bg-navy-surface border border-card-surface/15 text-card-surface placeholder:text-purple-light/70 font-body text-body-sm focus:border-electric-purple focus:outline-none transition-colors"
              />
            </form>

            <Link
              to="/search"
              aria-label="Search events"
              className="xl:hidden w-[44px] h-[44px] rounded-full bg-navy-surface text-card-surface inline-flex items-center justify-center hover:bg-electric-purple/30 transition-colors motion-reduce:transition-none shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                search
              </span>
            </Link>

            <Link
              to="/wishlist"
              aria-label="Wishlist"
              title="Wishlist"
              className="hidden lg:inline-flex w-[44px] h-[44px] rounded-full bg-navy-surface/70 text-purple-light hover:text-card-surface hover:bg-electric-purple/25 items-center justify-center transition-colors motion-reduce:transition-none shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                favorite_border
              </span>
            </Link>

            {ticketCount > 0 && (
              <Link
                to="/cart"
                aria-label={`Cart (${ticketCount} tickets)`}
                className="min-h-[44px] px-sm rounded-full bg-electric-purple text-card-surface font-label text-label-md inline-flex items-center gap-micro whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  shopping_bag
                </span>
                <span className="tabular-nums">{ticketCount}</span>
              </Link>
            )}

            {user ? (
              <div className="flex items-center gap-xs shrink-0">
                <Link
                  to="/notifications"
                  aria-label="Notifications"
                  className="hidden sm:inline-flex w-[44px] h-[44px] rounded-full bg-navy-surface text-card-surface items-center justify-center hover:bg-electric-purple/30 shrink-0"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    notifications
                  </span>
                </Link>
                <Link
                  to="/my-bookings"
                  className="hidden lg:inline-flex min-h-[44px] px-sm rounded-md bg-navy-surface text-card-surface font-label text-label-md items-center gap-micro border border-card-surface/15 hover:border-electric-purple whitespace-nowrap shrink-0"
                >
                  <span
                    className="material-symbols-outlined text-[18px] text-vibrant-orange"
                    aria-hidden="true"
                  >
                    confirmation_number
                  </span>
                  <span>Bookings</span>
                </Link>
                <Link
                  to="/profile"
                  aria-label={`Profile (${user.name})`}
                  className="hidden sm:inline-flex min-h-[44px] min-w-[44px] px-xs sm:px-sm rounded-md bg-electric-purple text-card-surface font-label text-label-md items-center justify-center gap-micro whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    person
                  </span>
                  <span className="hidden md:inline">{user.name.split(' ')[0]}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate('/');
                  }}
                  aria-label="Logout"
                  title="Logout"
                  className="hidden lg:inline-flex w-[44px] h-[44px] rounded-md bg-navy-surface text-purple-light hover:text-card-surface items-center justify-center shrink-0"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    logout
                  </span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-xs shrink-0">
                <Link
                  to="/login"
                  className="hidden sm:inline-flex min-h-[44px] px-sm rounded-md bg-navy-surface text-card-surface font-label text-label-md xl:text-label-lg border border-card-surface/15 items-center hover:border-electric-purple transition-colors whitespace-nowrap shrink-0"
                >
                  Login
                </Link>
                <Link
                  to="/register"
                  className="hidden sm:inline-flex min-h-[44px] px-sm sm:px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md xl:text-label-lg items-center hover:bg-purple-deep transition whitespace-nowrap shrink-0"
                >
                  Sign Up
                </Link>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle navigation menu"
              className="lg:hidden w-[44px] h-[44px] rounded-md bg-navy-surface text-card-surface border border-card-surface/15 inline-flex items-center justify-center shrink-0"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                {mobileMenuOpen ? 'close' : 'menu'}
              </span>
            </button>
          </div>
        </div>

        {/* COLLAPSED TABLET & MOBILE DRAWER MENU (<1024px) */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile menu"
            className="lg:hidden bg-navy-surface border-t border-card-surface/10 px-md py-sm flex flex-col gap-xs eg-page-enter"
          >
            {DESKTOP_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center ${
                    isActive
                      ? 'bg-electric-purple text-card-surface'
                      : 'text-purple-light hover:bg-deep-navy'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <Link
              to={orgLink}
              onClick={() => setMobileMenuOpen(false)}
              className="min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center text-purple-light hover:bg-deep-navy"
            >
              For Organizers
            </Link>
            <Link
              to="/wishlist"
              onClick={() => setMobileMenuOpen(false)}
              className="min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center text-purple-light hover:bg-deep-navy"
            >
              Wishlist
            </Link>
            {user ? (
              <>
                <Link
                  to="/notifications"
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center text-purple-light hover:bg-deep-navy"
                >
                  Notifications
                </Link>
                <Link
                  to="/my-bookings"
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center text-card-surface hover:bg-deep-navy"
                >
                  My Bookings
                </Link>
                <Link
                  to="/profile"
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center text-card-surface hover:bg-deep-navy"
                >
                  Profile
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    setMobileMenuOpen(false);
                    navigate('/');
                  }}
                  className="min-h-[44px] px-sm rounded-md font-label text-label-lg text-left text-purple-light hover:bg-deep-navy"
                >
                  Logout
                </button>
              </>
            ) : (
              <div className="flex items-center gap-xs pt-xs border-t border-card-surface/10">
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center justify-center text-card-surface bg-deep-navy border border-card-surface/15"
                >
                  Login
                </Link>
                <Link
                  to="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center justify-center text-card-surface bg-electric-purple"
                >
                  Sign Up
                </Link>
              </div>
            )}
          </nav>
        )}
      </header>

      {/* MAIN CONTENT */}
      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>

      {/* PREMIUM FOOTER */}
      <SiteFooter />

      {/* MOBILE BOTTOM NAVIGATION */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-card-surface border-t border-border-line px-xs py-micro grid grid-cols-5 shadow-md"
      >
        <NavLink
          to="/"
          className={({ isActive }) =>
            `min-h-[48px] flex flex-col items-center justify-center ${
              isActive ? 'text-electric-purple' : 'text-secondary-text'
            }`
          }
        >
          <span className="material-symbols-outlined text-[22px]" aria-hidden="true">home</span>
          <span className="font-label text-label-sm">Home</span>
        </NavLink>
        <NavLink
          to="/explore"
          className={({ isActive }) =>
            `min-h-[48px] flex flex-col items-center justify-center ${
              isActive ? 'text-electric-purple' : 'text-secondary-text'
            }`
          }
        >
          <span className="material-symbols-outlined text-[22px]" aria-hidden="true">explore</span>
          <span className="font-label text-label-sm">Explore</span>
        </NavLink>
        <NavLink
          to="/my-bookings"
          className={({ isActive }) =>
            `min-h-[48px] flex flex-col items-center justify-center ${
              isActive ? 'text-electric-purple' : 'text-secondary-text'
            }`
          }
        >
          <span className="material-symbols-outlined text-[22px]" aria-hidden="true">confirmation_number</span>
          <span className="font-label text-label-sm">Tickets</span>
        </NavLink>
        <NavLink
          to="/wishlist"
          className={({ isActive }) =>
            `min-h-[48px] flex flex-col items-center justify-center ${
              isActive ? 'text-electric-purple' : 'text-secondary-text'
            }`
          }
        >
          <span className="material-symbols-outlined text-[22px]" aria-hidden="true">favorite_border</span>
          <span className="font-label text-label-sm">Wishlist</span>
        </NavLink>
        <NavLink
          to="/profile"
          className={({ isActive }) =>
            `min-h-[48px] flex flex-col items-center justify-center ${
              isActive ? 'text-electric-purple' : 'text-secondary-text'
            }`
          }
        >
          <span className="material-symbols-outlined text-[22px]" aria-hidden="true">person</span>
          <span className="font-label text-label-sm">Profile</span>
        </NavLink>
      </nav>
    </div>
  );
}
