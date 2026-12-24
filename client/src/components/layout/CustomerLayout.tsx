import React, { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useCity, CITIES } from '../../context/CityContext';
import { useCart } from '../../context/CartContext';
import { CitySelector } from '../ui/DiscoveryTiles';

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

      {/* TOP NAVIGATION — strict single-row no-wrap across 1366/1024; collapses cleanly <1024px */}
      <header className="bg-deep-navy text-card-surface sticky top-0 z-40 border-b border-navy-surface">
        <div className="max-w-container-max mx-auto px-sm md:px-md h-[68px] flex items-center justify-between gap-xs">
          <div className="flex items-center gap-xs md:gap-sm lg:gap-md min-w-0">
            <Link
              to="/"
              aria-label="Event Ghuru Home"
              className="flex items-center gap-xs shrink-0"
            >
              <span className="w-9 h-9 rounded-sm bg-electric-purple text-card-surface inline-flex items-center justify-center shrink-0">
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
              className="hidden lg:flex items-center gap-sm xl:gap-md ml-xs shrink-0"
            >
              {DESKTOP_LINKS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `font-label text-label-md xl:text-label-lg whitespace-nowrap shrink-0 min-h-[44px] inline-flex items-center transition-colors ${
                      isActive
                        ? 'text-card-surface underline decoration-vibrant-orange underline-offset-8'
                        : 'text-purple-light hover:text-card-surface'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              <Link
                to={orgLink}
                className="font-label text-label-md xl:text-label-lg whitespace-nowrap shrink-0 min-h-[44px] inline-flex items-center text-purple-light hover:text-card-surface transition-colors"
              >
                For Organizers
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-xs shrink-0">
            <Link
              to="/search"
              aria-label="Search events"
              className="w-[44px] h-[44px] rounded-full bg-navy-surface text-card-surface inline-flex items-center justify-center hover:bg-electric-purple/30 transition-colors shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                search
              </span>
            </Link>

            <Link
              to="/wishlist"
              aria-label="Wishlist"
              className="hidden xl:inline-flex min-h-[44px] px-sm rounded-md text-purple-light hover:text-card-surface font-label text-label-lg items-center gap-micro whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                favorite_border
              </span>
              <span>Wishlist</span>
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
                  to="/my-bookings"
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[44px] px-sm rounded-md font-label text-label-lg flex items-center text-card-surface hover:bg-deep-navy"
                >
                  My Bookings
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
      <main id="main-content" tabIndex={-1} className="flex-1 pb-24 lg:pb-0 outline-none">
        {children}
      </main>

      {/* HONEST FOOTER */}
      <footer className="bg-deep-navy text-card-surface mt-2xl hidden lg:block">
        <div className="max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-1 md:grid-cols-4 gap-lg">
          <div className="flex flex-col gap-xs">
            <div className="flex items-center gap-xs">
              <span className="w-8 h-8 rounded-sm bg-electric-purple inline-flex items-center justify-center">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  confirmation_number
                </span>
              </span>
              <span className="font-headline text-title-md">Event Ghuru</span>
            </div>
            <p className="font-body text-body-md text-purple-light">
              Discover live events and book verified QR passes across India with transparent pricing.
            </p>
          </div>
          <div className="flex flex-col gap-xs">
            <span className="font-label text-label-sm uppercase text-purple-light">Discover</span>
            <Link to="/explore" className="font-body text-body-md text-card-surface hover:text-purple-light">
              All Live Events
            </Link>
            <Link to="/categories" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Categories
            </Link>
            <Link to="/map" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Interactive Map
            </Link>
            <Link to="/reviews" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Verified Reviews
            </Link>
          </div>
          <div className="flex flex-col gap-xs">
            <span className="font-label text-label-sm uppercase text-purple-light">
              Organizers &amp; Help
            </span>
            <Link to="/for-organizers" className="font-body text-body-md text-card-surface hover:text-purple-light">
              For Organizers
            </Link>
            <Link to="/about" className="font-body text-body-md text-card-surface hover:text-purple-light">
              About Event Ghuru
            </Link>
            <Link to="/help" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Help &amp; FAQ
            </Link>
            <Link to="/contact" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Contact &amp; Grievance
            </Link>
          </div>
          <div className="flex flex-col gap-xs">
            <span className="font-label text-label-sm uppercase text-purple-light">Legal</span>
            <Link to="/terms" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Terms of Service
            </Link>
            <Link to="/privacy" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Privacy Policy
            </Link>
            <Link to="/refund-policy" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Refund &amp; Cancellation
            </Link>
          </div>
        </div>
        <div className="border-t border-navy-surface">
          <div className="max-w-container-max mx-auto px-sm md:px-md py-md flex flex-col md:flex-row items-center justify-between gap-sm">
            <p className="font-label text-label-sm text-purple-light">
              © 2026 Event Ghuru. All rights reserved.
            </p>
            <p className="font-label text-label-sm text-purple-light">
              Payments via Razorpay: UPI • RuPay • Visa • Mastercard • NetBanking
            </p>
          </div>
        </div>
      </footer>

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
