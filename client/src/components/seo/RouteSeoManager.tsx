import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

function upsertHeadTag(
  selector: string,
  tagName: 'meta' | 'link',
  attrs: Record<string, string>
) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement(tagName);
    document.head.appendChild(el);
  }
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
}

const STATIC_META: Record<string, { title: string; description: string; noIndex?: boolean }> = {
  '/': {
    title: 'Event Ghuru — Discover Live Concerts, Comedy & Experiences in India',
    description:
      'Discover live concerts, comedy specials, food festivals, workshops & sports screenings across India with transparent INR pricing and instant QR tickets.',
  },
  '/categories': {
    title: 'Event Categories — Music, Comedy, Workshops & Sports | Event Ghuru',
    description: 'Browse live entertainment by category across major Indian cities on Event Ghuru.',
  },
  '/search': {
    title: 'Search Events & Venues | Event Ghuru',
    description: 'Search upcoming concerts, comedy shows, and workshops by city, date, or price.',
  },
  '/map': {
    title: 'Events Near Me — Interactive Map View | Event Ghuru',
    description: 'Explore live events near you on an interactive city map with all-in INR prices.',
  },
  '/reviews': {
    title: 'Verified Attendee Reviews | Event Ghuru',
    description: 'Read verified reviews submitted by attendees with confirmed bookings on Event Ghuru.',
  },
  '/for-organizers': {
    title: 'For Organizers — Host Events & Sell QR Tickets | Event Ghuru',
    description:
      'Host concerts, comedy nights, and workshops with Razorpay INR checkout, KYC verification, gate scanner & settlement tracking.',
  },
  '/about': {
    title: 'About Event Ghuru — Verified Organizers & Secure Razorpay Checkout',
    description: 'Learn how Event Ghuru verifies organizers and processes secure Razorpay INR ticket bookings.',
  },
  '/contact': {
    title: 'Contact Support & Grievance Desk | Event Ghuru',
    description: 'Reach Event Ghuru attendee support, organizer onboarding, and grievance resolution desk.',
  },
  '/help': {
    title: 'Help & FAQs — Tickets, Refunds, QR Passes & Coins | Event Ghuru',
    description: 'Answers to common questions about QR tickets, all-in INR pricing, cancellations, and hosting events.',
  },
  '/terms': {
    title: 'Terms of Service | Event Ghuru',
    description: 'Terms governing use of the Event Ghuru live event discovery and ticketing marketplace.',
  },
  '/privacy': {
    title: 'Privacy Policy | Event Ghuru',
    description: 'How Event Ghuru protects attendee and organizer personal information and masked identifiers.',
  },
  '/refund-policy': {
    title: 'Refund & Cancellation Policy | Event Ghuru',
    description: 'Understand attendee cancellation rules and organizer-cancelled event refunds in INR.',
  },
};

export function RouteSeoManager() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    // EventDetailsPage manages event-specific JSON-LD, OG image, and canonical URL
    if (/^\/events\/[^/]+$/.test(pathname)) return;
    // AdminLoginPage sets its own noindex/title
    if (pathname === '/admin/login') return;

    const params = new URLSearchParams(search);
    const origin = window.location.origin;

    const isPrivate =
      pathname.startsWith('/admin') ||
      pathname.startsWith('/organizer') ||
      pathname === '/design-system' ||
      ['/my-bookings', '/wishlist', '/profile', '/notifications', '/cart', '/checkout', '/payment', '/login', '/register'].includes(pathname) ||
      pathname.startsWith('/ticket/') ||
      pathname.startsWith('/booking-confirmed/');

    let title = STATIC_META[pathname]?.title || 'Event Ghuru — Live Events & Tickets';
    let description =
      STATIC_META[pathname]?.description ||
      'Discover live concerts, comedy specials, workshops & festivals across India on Event Ghuru.';
    let canonical = `${origin}${pathname}`;

    if (pathname === '/explore') {
      const city = params.get('city');
      const category = params.get('category');
      const scope = [category, city && city !== 'All' ? `in ${city}` : ''].filter(Boolean).join(' ');
      title = scope
        ? `${scope} Events & Tickets | Event Ghuru`
        : 'Explore Upcoming Events Across India | Event Ghuru';
      description = scope
        ? `Book verified ${scope.toLowerCase()} tickets with all-in INR pricing and instant QR delivery on Event Ghuru.`
        : 'Filter upcoming concerts, comedy shows, food festivals, and workshops by city, date, and budget.';
      const cleanParams = new URLSearchParams();
      if (city && city !== 'All') cleanParams.set('city', city);
      if (category) cleanParams.set('category', category);
      const qs = cleanParams.toString();
      canonical = qs ? `${origin}/explore?${qs}` : `${origin}/explore`;
    }

    document.title = title;
    upsertHeadTag('meta[name="description"]', 'meta', { name: 'description', content: description });
    upsertHeadTag('meta[property="og:title"]', 'meta', { property: 'og:title', content: title });
    upsertHeadTag('meta[property="og:description"]', 'meta', {
      property: 'og:description',
      content: description,
    });
    upsertHeadTag('meta[property="og:url"]', 'meta', { property: 'og:url', content: canonical });
    upsertHeadTag('link[rel="canonical"]', 'link', { rel: 'canonical', href: canonical });
    upsertHeadTag('meta[name="robots"]', 'meta', {
      name: 'robots',
      content: isPrivate ? 'noindex, nofollow' : 'index, follow',
    });
  }, [pathname, search]);

  return null;
}
