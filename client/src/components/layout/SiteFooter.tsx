import { Link } from 'react-router-dom';

interface FooterLinkItem {
  label: string;
  to: string;
  icon: string;
}

const DISCOVER_LINKS: FooterLinkItem[] = [
  { label: 'Explore Events', to: '/explore', icon: 'explore' },
  { label: 'Trending Events', to: '/explore?sort=popular', icon: 'trending_up' },
  { label: 'Categories', to: '/categories', icon: 'grid_view' },
  { label: 'Popular Locations', to: '/map', icon: 'map' },
  { label: 'Plan My Weekend', to: '/plan', icon: 'auto_awesome' },
  { label: 'Group Ghuru', to: '/groups', icon: 'groups' },
  { label: 'Verified Reviews', to: '/reviews', icon: 'verified' },
];

const ORGANIZER_LINKS: FooterLinkItem[] = [
  { label: 'Become an Organizer', to: '/for-organizers', icon: 'storefront' },
  { label: 'Organizer Studio', to: '/organizer/dashboard', icon: 'dashboard' },
  { label: 'Create an Event', to: '/organizer/create-event', icon: 'add_circle' },
  { label: 'Sell-Out Studio', to: '/organizer/sell-out', icon: 'campaign' },
];

const SUPPORT_LINKS: FooterLinkItem[] = [
  { label: 'Help & FAQ', to: '/help', icon: 'help' },
  { label: 'Contact Us', to: '/contact', icon: 'support_agent' },
  { label: 'Booking Support', to: '/my-bookings', icon: 'confirmation_number' },
  { label: 'About Event Ghuru', to: '/about', icon: 'info' },
];

const LEGAL_LINKS: FooterLinkItem[] = [
  { label: 'Terms & Conditions', to: '/terms', icon: 'description' },
  { label: 'Privacy Policy', to: '/privacy', icon: 'shield' },
  { label: 'Refund & Cancellation', to: '/refund-policy', icon: 'currency_rupee' },
];

const PAYMENT_BADGES = [
  { label: 'Razorpay', accent: true },
  { label: 'UPI', accent: false },
  { label: 'RuPay', accent: false },
  { label: 'Visa', accent: false },
  { label: 'Mastercard', accent: false },
  { label: 'NetBanking', accent: false },
  { label: 'Wallets', accent: false },
];

function FooterColumn({ title, links }: { title: string; links: FooterLinkItem[] }) {
  return (
    <div className="flex flex-col gap-sm">
      <h2 className="font-label text-label-sm uppercase tracking-widest text-purple-light">
        {title}
      </h2>
      <ul className="flex flex-col gap-xs">
        {links.map((item) => (
          <li key={item.to}>
            <Link
              to={item.to}
              className="group min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-xs py-micro font-body text-body-md text-card-surface/85 hover:text-card-surface transition-all duration-200 hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-purple rounded-sm"
            >
              <span
                className="material-symbols-outlined text-[16px] text-purple-light/70 group-hover:text-vibrant-orange transition-colors duration-200 motion-reduce:transition-none shrink-0"
                aria-hidden="true"
              >
                {item.icon}
              </span>
              <span>{item.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="relative overflow-hidden bg-gradient-to-b from-navy-surface via-deep-navy to-midnight text-card-surface mt-2xl pb-24 lg:pb-0">
      {/* Top luminous gradient divider */}
      <div
        aria-hidden="true"
        className="h-px w-full bg-gradient-to-r from-transparent via-electric-purple/70 to-transparent"
      />

      {/* Subtle ambient background glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-24 h-72 w-72 rounded-full bg-electric-purple/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 right-0 h-72 w-72 rounded-full bg-vibrant-orange/10 blur-3xl"
      />

      <div className="relative max-w-container-max mx-auto px-sm md:px-md py-xl lg:py-2xl flex flex-col gap-xl">
        {/* Top Row: Brand Identity + 4 Organized Navigation Columns */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-xl items-start">
          {/* Brand Section */}
          <div className="xl:col-span-4 flex flex-col gap-md">
            <Link
              to="/"
              className="group inline-flex items-center gap-sm w-fit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-purple rounded-md"
            >
              <span className="w-10 h-10 rounded-md bg-gradient-to-br from-electric-purple to-purple-deep shadow-md shadow-electric-purple/30 inline-flex items-center justify-center transition-transform duration-200 group-hover:scale-105 motion-reduce:transition-none motion-reduce:transform-none">
                <span className="material-symbols-outlined text-[22px] text-card-surface" aria-hidden="true">
                  confirmation_number
                </span>
              </span>
              <span className="flex flex-col">
                <span className="font-headline text-headline-md leading-tight text-card-surface">
                  Event Ghuru
                </span>
                <span className="font-label text-label-sm text-purple-light tracking-wide">
                  Discover. Experience. Celebrate.
                </span>
              </span>
            </Link>

            <p className="font-body text-body-md text-card-surface/75 max-w-sm leading-relaxed">
              Verified live-experience marketplace across India. Transparent all-in pricing, instant QR passes, and effortless group outing planning.
            </p>

            {/* Real platform trust highlights */}
            <div className="flex flex-wrap gap-xs pt-micro">
              <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/10 font-label text-label-sm text-card-surface/90">
                <span className="material-symbols-outlined text-[15px] text-success" aria-hidden="true">
                  verified_user
                </span>
                KYC-Verified Hosts
              </span>
              <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/10 font-label text-label-sm text-card-surface/90">
                <span className="material-symbols-outlined text-[15px] text-vibrant-orange" aria-hidden="true">
                  receipt_long
                </span>
                All-In Pricing
              </span>
              <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-navy-surface/80 border border-card-surface/10 font-label text-label-sm text-card-surface/90">
                <span className="material-symbols-outlined text-[15px] text-purple-light" aria-hidden="true">
                  qr_code_2
                </span>
                Instant QR Entry
              </span>
            </div>
          </div>

          {/* Organized 4-Column Navigation */}
          <nav
            aria-label="Footer navigation"
            className="xl:col-span-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-lg"
          >
            <FooterColumn title="Discover" links={DISCOVER_LINKS} />
            <FooterColumn title="For Organizers" links={ORGANIZER_LINKS} />
            <FooterColumn title="Customer Support" links={SUPPORT_LINKS} />
            <FooterColumn title="Legal & Trust" links={LEGAL_LINKS} />
          </nav>
        </div>

        {/* Secure Payment & Supported Methods Bar */}
        <div className="rounded-lg border border-card-surface/10 bg-navy-surface/45 backdrop-blur-sm px-md py-md flex flex-col lg:flex-row items-start lg:items-center justify-between gap-md">
          <div className="flex items-center gap-sm">
            <span className="w-9 h-9 rounded-full bg-success/15 border border-success/30 inline-flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[18px] text-success" aria-hidden="true">
                lock
              </span>
            </span>
            <div>
              <p className="font-label text-label-md text-card-surface">
                Supported Payment Methods
              </p>
              <p className="font-body text-label-sm text-card-surface/70">
                Checkout powered by Razorpay (where configured)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-xs">
            {PAYMENT_BADGES.map((badge) => (
              <span
                key={badge.label}
                className={`px-sm py-micro rounded-md font-label text-label-sm border transition-colors duration-200 ${
                  badge.accent
                    ? 'bg-electric-purple/20 border-electric-purple/40 text-card-surface hover:bg-electric-purple/30'
                    : 'bg-card-surface/5 border-card-surface/15 text-card-surface/85 hover:border-purple-light/40'
                }`}
              >
                {badge.label}
              </span>
            ))}
          </div>
        </div>

        {/* Bottom Copyright Row */}
        <div className="border-t border-card-surface/10 pt-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-xs">
          <p className="font-label text-label-sm text-card-surface/70">
            © {year} Event Ghuru. All rights reserved.
          </p>
          <p className="font-label text-label-sm text-purple-light/80">
            Made for live experiences across India · INR (₹)
          </p>
        </div>
      </div>
    </footer>
  );
}
