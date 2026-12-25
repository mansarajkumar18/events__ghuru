import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api';

export function ThinCityAlertCard({
  city,
  userEmail,
  sameCityCount,
}: {
  city: string;
  userEmail?: string | null;
  sameCityCount: number;
}) {
  const [email, setEmail] = useState(userEmail || '');
  const [category, setCategory] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSavedMsg('');
    setSubmitting(true);
    try {
      await apiFetch('/events/alerts', {
        method: 'POST',
        body: JSON.stringify({
          email,
          city,
          category: category || undefined,
        }),
      });
      setSavedMsg(`Alert saved. We will notify ${email.trim()} when new ${city} shows launch.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save alert right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-purple-light/55 border border-electric-purple/25 rounded-lg p-md md:p-lg flex flex-col lg:flex-row lg:items-center justify-between gap-md">
      <div className="max-w-xl flex flex-col gap-micro">
        <span className="font-label text-label-sm uppercase text-purple-deep">
          Expanding in {city}
        </span>
        <h3 className="font-title text-headline-md text-main-text">
          {sameCityCount === 1
            ? `${city}'s featured live event is highlighted in the spotlight above`
            : `Launching more shows in ${city} soon`}
        </h3>
        <p className="font-body text-body-md text-secondary-text">
          While we onboard new verified organizers in {city}, save an email alert for new drops or
          explore active shows in nearby hubs below.
        </p>
      </div>

      <form onSubmit={handleSubscribe} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-xs w-full lg:w-auto">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Your email for alerts"
          aria-label={`Email for ${city} event alerts`}
          className="min-h-[44px] px-sm rounded-md border border-border-line bg-card-surface text-body-md text-main-text focus:outline-none focus:border-electric-purple sm:w-56"
        />
        <select
          aria-label="Alert category preference"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="min-h-[44px] px-sm rounded-md border border-border-line bg-card-surface text-body-md text-main-text focus:outline-none focus:border-electric-purple"
        >
          <option value="">All Categories</option>
          <option value="Concerts">Concerts</option>
          <option value="Comedy">Comedy</option>
          <option value="Food Festivals">Food Festivals</option>
          <option value="Workshops">Workshops</option>
          <option value="Tech & Meetups">Tech &amp; Meetups</option>
        </select>
        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:bg-purple-deep transition whitespace-nowrap disabled:opacity-60"
        >
          {submitting ? 'Saving...' : 'Notify Me'}
        </button>
      </form>

      {(savedMsg || errorMsg) && (
        <p
          role="status"
          className={`w-full font-body text-body-sm ${errorMsg ? 'text-error' : 'text-success'}`}
        >
          {errorMsg || savedMsg}
        </p>
      )}
    </div>
  );
}

/**
 * Educates customers strictly on built-and-verified guarantees today plus transparent organizer fees.
 */
export function HomeValuePropsSection({
  commissionPercent,
}: {
  commissionPercent: number;
}) {
  return (
    <div className="flex flex-col gap-xl">
      {/* HOW NO-SURPRISE PRICING & BOOKING WORK (built capabilities only) */}
      <section className="flex flex-col gap-md">
        <div>
          <h2 className="font-headline text-headline-lg text-main-text">
            Why Book Through Event Ghuru
          </h2>
          <p className="font-body text-body-md text-secondary-text">
            Built to eliminate hidden fees, fake listings, and gate confusion
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-md">
          <div className="bg-card-surface border border-border-line rounded-lg p-md shadow-sm flex flex-col gap-xs">
            <span className="w-10 h-10 rounded-md bg-success/15 text-success inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                receipt_long
              </span>
            </span>
            <h3 className="font-title text-title-md text-main-text">All-In Pricing Upfront</h3>
            <p className="font-body text-body-md text-secondary-text">
              Every card displays total entry cost including platform fee and 18% GST on fee before
              you ever tap Book Tickets.
            </p>
          </div>
          <div className="bg-card-surface border border-border-line rounded-lg p-md shadow-sm flex flex-col gap-xs">
            <span className="w-10 h-10 rounded-md bg-purple-light text-purple-deep inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                verified_user
              </span>
            </span>
            <h3 className="font-title text-title-md text-main-text">KYC-Verified Hosts &amp; Instant QR</h3>
            <p className="font-body text-body-md text-secondary-text">
              Organizers undergo KYC &amp; bank verification before paid ticket sales, and confirmed
              passes generate instant QR tickets.
            </p>
          </div>
          <div className="bg-card-surface border border-border-line rounded-lg p-md shadow-sm flex flex-col gap-xs">
            <span className="w-10 h-10 rounded-md bg-info/15 text-info inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                policy
              </span>
            </span>
            <h3 className="font-title text-title-md text-main-text">Pre-Booking Refund Clarity</h3>
            <p className="font-body text-body-md text-secondary-text">
              Every event page clearly states the organizer&apos;s cancellation window and GST invoice
              records inside My Bookings.
            </p>
          </div>
        </div>
      </section>

      {/* ORGANIZER CTA WITH LIVE TRANSPARENT FEES */}
      <section className="rounded-lg bg-deep-navy text-card-surface border border-navy-surface p-lg md:p-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-md shadow-md">
        <div className="max-w-2xl flex flex-col gap-xs">
          <span className="px-sm py-micro rounded-full bg-electric-purple/25 text-purple-light font-label text-label-sm uppercase w-fit">
            Organizer Studio • Transparent {commissionPercent}% Commission
          </span>
          <h2 className="font-headline text-headline-lg text-card-surface">
            Hosting a concert, comedy night, or workshop?
          </h2>
          <p className="font-body text-body-md text-purple-light">
            Go live with KYC trust badges, promo codes, attendee broadcast announcements, QR gate
            scanning, and itemized settlement payouts.
          </p>
        </div>
        <Link
          to="/for-organizers"
          className="min-h-[48px] px-lg rounded-md bg-electric-purple text-card-surface font-label text-label-lg inline-flex items-center gap-xs hover:bg-purple-deep transition shrink-0"
        >
          <span>Host Your Event</span>
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            arrow_forward
          </span>
        </Link>
      </section>
    </div>
  );
}
