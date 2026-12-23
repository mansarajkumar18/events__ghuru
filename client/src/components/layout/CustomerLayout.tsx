import React, { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useCity, CITIES } from '../../context/CityContext';
import { useCart } from '../../context/CartContext';

export function CustomerLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { city, setCity } = useCity();
  const { ticketCount } = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [cityOpen, setCityOpen] = useState(false);

  const handleSelectCity = (nextCity: string) => {
    setCity(nextCity);
    setCityOpen(false);
    if (['/explore', '/search', '/map'].includes(location.pathname)) {
      const next = new URLSearchParams(searchParams);
      next.set('city', nextCity);
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <div className="bg-page-bg text-main-text font-body min-h-screen flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-md focus:py-xs focus:rounded-md focus:bg-electric-purple focus:text-card-surface focus:font-label"
      >
        Skip to main content
      </a>
      {/* TOP NAVIGATION */}
      <header className="bg-deep-navy text-card-surface sticky top-0 z-40 border-b border-navy-surface">
        <div className="max-w-container-max mx-auto px-2 sm:px-md h-[64px] sm:h-[72px] flex items-center justify-between gap-1 sm:gap-sm">
          <div className="flex items-center gap-1 sm:gap-md shrink-0">
            <Link to="/" className="flex items-center gap-1 sm:gap-xs shrink-0">
              <span className="w-7 h-7 sm:w-9 sm:h-9 rounded-sm bg-electric-purple text-card-surface inline-flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[16px] sm:text-[20px]" aria-hidden="true">
                  confirmation_number
                </span>
              </span>
              <span className="font-headline text-[12.5px] sm:text-title-md text-card-surface tracking-tight whitespace-nowrap">
                Event Ghuru
              </span>
            </Link>

            {/* City Switcher — globally accessible on desktop & mobile (360px/390px) */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setCityOpen((o) => !o)}
                aria-expanded={cityOpen}
                aria-label={`Select city, currently ${city}`}
                className="min-h-[34px] sm:min-h-[44px] px-1.5 sm:px-sm rounded-full bg-navy-surface text-card-surface font-label text-[11px] sm:text-label-md inline-flex items-center gap-[2px] sm:gap-micro border border-card-surface/10 hover:border-electric-purple transition-colors max-w-[68px] sm:max-w-none"
              >
                <span className="material-symbols-outlined text-[14px] sm:text-[18px] text-vibrant-orange shrink-0" aria-hidden="true">
                  location_on
                </span>
                <span className="truncate">{city === 'All' ? 'All Cities' : city}</span>
                <span className="material-symbols-outlined text-[14px] sm:text-[18px] shrink-0" aria-hidden="true">expand_more</span>
              </button>
              {cityOpen && (
                <div className="absolute left-0 mt-xs w-48 bg-card-surface text-main-text rounded-md shadow-xl border border-border-line py-xs z-50">
                  {CITIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => handleSelectCity(c)}
                      className={`w-full text-left px-sm py-xs font-label text-label-md hover:bg-purple-light flex items-center justify-between ${
                        city === c ? 'text-electric-purple bg-purple-light/50' : ''
                      }`}
                    >
                      <span>{c === 'All' ? 'All Cities' : c}</span>
                      {city === c && (
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">check</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <nav aria-label="Primary" className="hidden lg:flex items-center gap-sm xl:gap-md ml-xs shrink-0">
              <NavLink
                to="/explore"
                className={({ isActive }) =>
                  `font-label text-label-lg whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'text-card-surface underline decoration-vibrant-orange underline-offset-8'
                      : 'text-purple-light hover:text-card-surface'
                  }`
                }
              >
                Explore
              </NavLink>
              <NavLink
                to="/categories"
                className={({ isActive }) =>
                  `font-label text-label-lg whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'text-card-surface underline decoration-vibrant-orange underline-offset-8'
                      : 'text-purple-light hover:text-card-surface'
                  }`
                }
              >
                Categories
              </NavLink>
              <NavLink
                to="/map"
                className={({ isActive }) =>
                  `font-label text-label-lg whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'text-card-surface underline decoration-vibrant-orange underline-offset-8'
                      : 'text-purple-light hover:text-card-surface'
                  }`
                }
              >
                Map View
              </NavLink>
              <Link
                to={user?.role === 'ORGANIZER' || user?.role === 'ADMIN' ? '/organizer/dashboard' : '/for-organizers'}
                className="font-label text-label-lg whitespace-nowrap shrink-0 text-purple-light hover:text-card-surface transition-colors"
              >
                For Organizers
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-1 sm:gap-xs shrink-0">
            <Link
              to="/search"
              aria-label="Search events"
              className="w-[34px] h-[34px] sm:w-[44px] sm:h-[44px] rounded-full bg-navy-surface text-card-surface inline-flex items-center justify-center hover:bg-electric-purple/30 transition-colors shrink-0"
            >
              <span className="material-symbols-outlined text-[17px] sm:text-[20px]" aria-hidden="true">search</span>
            </Link>

            <Link
              to="/wishlist"
              className="hidden md:inline-flex min-h-[44px] px-xs xl:px-sm rounded-md text-purple-light hover:text-card-surface font-label text-label-lg items-center gap-micro whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">favorite_border</span>
              <span>Wishlist</span>
            </Link>

            {ticketCount > 0 && (
              <Link
                to="/cart"
                aria-label={`Cart (${ticketCount} tickets)`}
                className="min-h-[34px] sm:min-h-[44px] px-2 sm:px-sm rounded-full bg-electric-purple text-card-surface font-label text-[12px] sm:text-label-md inline-flex items-center gap-1 sm:gap-micro whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[15px] sm:text-[18px]" aria-hidden="true">shopping_bag</span>
                <span className="tabular-nums">{ticketCount}</span>
              </Link>
            )}

            {user ? (
              <div className="flex items-center gap-1 xl:gap-xs shrink-0">
                <Link
                  to="/notifications"
                  aria-label="Notifications"
                  className="w-[34px] h-[34px] sm:w-[40px] sm:h-[40px] xl:w-[44px] xl:h-[44px] rounded-full bg-navy-surface text-card-surface inline-flex items-center justify-center hover:bg-electric-purple/30 shrink-0"
                >
                  <span className="material-symbols-outlined text-[17px] sm:text-[20px]" aria-hidden="true">notifications</span>
                </Link>
                <Link
                  to="/my-bookings"
                  className="hidden sm:inline-flex min-h-[40px] xl:min-h-[44px] px-xs xl:px-sm rounded-md bg-navy-surface text-card-surface font-label text-label-md items-center gap-micro border border-card-surface/15 hover:border-electric-purple whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-[18px] text-vibrant-orange" aria-hidden="true">
                    confirmation_number
                  </span>
                  <span>My Bookings</span>
                </Link>
                <Link
                  to="/profile"
                  aria-label={`Profile (${user.name})`}
                  className="w-[34px] h-[34px] sm:w-auto sm:h-auto sm:min-h-[40px] xl:min-h-[44px] sm:px-xs xl:px-sm rounded-md bg-electric-purple text-card-surface font-label text-label-md inline-flex items-center justify-center gap-micro whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-[17px] sm:text-[18px]" aria-hidden="true">person</span>
                  <span className="hidden md:inline">{user.name.split(' ')[0]}</span>
                </Link>
                {user.role === 'ADMIN' && (
                  <Link
                    to="/admin/dashboard"
                    className="hidden xl:inline-flex min-h-[44px] px-sm rounded-md bg-navy-surface border border-electric-purple text-purple-light font-label text-label-md items-center hover:bg-electric-purple/20 transition"
                  >
                    Admin
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate('/');
                  }}
                  aria-label="Logout"
                  title="Logout"
                  className="hidden sm:inline-flex w-[44px] h-[44px] rounded-md bg-navy-surface text-purple-light hover:text-card-surface items-center justify-center"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">logout</span>
                </button>
              </div>
            ) : (
              <>
                <Link
                  to="/login"
                  className="hidden sm:inline-flex min-h-[44px] px-sm rounded-md bg-navy-surface text-card-surface font-label text-label-lg border border-card-surface/15 items-center hover:border-electric-purple transition-colors whitespace-nowrap shrink-0"
                >
                  Login
                </Link>
                <Link
                  to="/register"
                  className="min-h-[34px] sm:min-h-[44px] px-2.5 sm:px-sm rounded-md bg-electric-purple text-card-surface font-label text-[12px] sm:text-label-lg inline-flex items-center hover:brightness-110 transition whitespace-nowrap shrink-0"
                >
                  Sign Up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 pb-2xl lg:pb-xl eg-page-enter outline-none">
        {children}
      </main>

      {/* DARK NAVY FOOTER */}
      <footer className="bg-deep-navy text-card-surface border-t border-navy-surface mt-auto pb-16 lg:pb-0">
        <div className="max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-2 md:grid-cols-5 gap-lg">
          <div className="col-span-2 md:col-span-1 flex flex-col gap-sm">
            <div className="flex items-center gap-xs">
              <span className="w-8 h-8 rounded-sm bg-electric-purple text-card-surface inline-flex items-center justify-center">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">confirmation_number</span>
              </span>
              <span className="font-headline text-title-md text-card-surface">Event Ghuru</span>
            </div>
            <p className="font-body text-body-md text-purple-light">
              Discover. Book. Experience. Live events across India.
            </p>
            <p className="font-label text-label-sm text-purple-light/90">
              Support: <a href="mailto:support@eventghuru.in" className="underline hover:text-card-surface">support@eventghuru.in</a>
            </p>
          </div>
          <div className="flex flex-col gap-xs">
            <span className="font-label text-label-sm uppercase text-purple-light">Discover</span>
            <Link to="/explore?category=Concerts" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Concerts &amp; Music
            </Link>
            <Link to="/categories" className="font-body text-body-md text-card-surface hover:text-purple-light">
              All Categories
            </Link>
            <Link to="/map" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Events Near Me
            </Link>
            <Link to="/reviews" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Attendee Reviews
            </Link>
          </div>
          <div className="flex flex-col gap-xs">
            <span className="font-label text-label-sm uppercase text-purple-light">Account</span>
            <Link to="/my-bookings" className="font-body text-body-md text-card-surface hover:text-purple-light">
              My Bookings &amp; QR
            </Link>
            <Link to="/wishlist" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Saved Wishlist
            </Link>
            <Link to="/profile" className="font-body text-body-md text-card-surface hover:text-purple-light">
              Profile &amp; Ghuru Coins
            </Link>
            <Link to="/for-organizers" className="font-body text-body-md text-card-surface hover:text-purple-light">
              For Organizers
            </Link>
          </div>
          <div className="flex flex-col gap-xs">
            <span className="font-label text-label-sm uppercase text-purple-light">Trust &amp; Support</span>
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
              © 2026 Event Ghuru • [Legal Entity Review Pending]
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
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-card-surface border-t border-border-line px-xs py-micro grid grid-cols-5"
      >
        <NavLink
          to="/"
          className={({ isActive }) =>
            `min-h-[48px] flex flex-col items-center justify-center ${
              isActive ? 'text-electric-purple' : 'text-muted-text'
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
              isActive ? 'text-electric-purple' : 'text-muted-text'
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
              isActive ? 'text-electric-purple' : 'text-muted-text'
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
              isActive ? 'text-electric-purple' : 'text-muted-text'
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
              isActive ? 'text-electric-purple' : 'text-muted-text'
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
