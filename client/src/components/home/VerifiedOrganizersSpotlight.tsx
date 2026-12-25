import { Link } from 'react-router-dom';
import { formatInr } from '../../lib/format';
import { TrustBadge } from '../ui/DiscoveryTiles';

export interface VerifiedOrganizerSpotlightItem {
  userId: string;
  brandName: string;
  city: string;
  categoryFocus: string;
  kycVerified: boolean;
  gstVerified: boolean;
  bankVerified: boolean;
  verifiedSince: string;
  liveEventCount: number;
  completedEventCount: number;
  ordersCount: number;
  followerCount: number;
  isFollowing: boolean;
  ratingAvg: number;
  ratingCount: number;
  nextEvent: {
    id: string;
    slug: string;
    title: string;
    city: string;
    category: string;
    coverImage: string;
    dateDisplay: string;
    minAllInPriceInr: number;
  } | null;
}

export function VerifiedOrganizersSpotlight({
  organizers,
}: {
  organizers: VerifiedOrganizerSpotlightItem[];
}) {
  if (organizers.length === 0) return null;

  return (
    <section className="flex flex-col gap-md">
      <div className="flex items-end justify-between gap-sm">
        <div>
          <h2 className="font-headline text-headline-lg text-main-text">
            Verified Organizers Spotlight
          </h2>
          <p className="font-body text-body-md text-secondary-text">
            Hosts with verified KYC &amp; bank credentials running live experiences right now
          </p>
        </div>
        <Link to="/for-organizers" className="font-label text-label-lg text-electric-purple hover:underline shrink-0">
          Become a verified host →
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
        {organizers.map((org) => (
          <article
            key={org.userId}
            className="bg-card-surface border border-border-line rounded-lg p-md shadow-sm eg-card-hover flex flex-col gap-sm"
          >
            <div className="flex items-start justify-between gap-sm">
              <div className="flex items-center gap-sm min-w-0">
                <span className="w-12 h-12 rounded-full bg-deep-navy text-card-surface font-headline text-title-md inline-flex items-center justify-center shrink-0">
                  {org.brandName.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <Link
                    to={`/organizers/${org.userId}`}
                    className="font-title text-title-md text-main-text hover:text-electric-purple truncate block"
                  >
                    {org.brandName}
                  </Link>
                  <p className="font-body text-body-sm text-secondary-text truncate">
                    {org.city} • {org.categoryFocus}
                  </p>
                </div>
              </div>
              <TrustBadge verified={org.kycVerified} label="KYC Verified" />
            </div>

            {/* Real verification checks */}
            <div className="flex flex-wrap gap-micro">
              {org.gstVerified && (
                <span className="px-xs py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text">
                  GST Checked
                </span>
              )}
              {org.bankVerified && (
                <span className="px-xs py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text">
                  Bank Verified
                </span>
              )}
              <span className="px-xs py-micro rounded-full bg-page-bg border border-border-line font-label text-label-sm text-secondary-text tabular-nums">
                {org.followerCount} follower{org.followerCount === 1 ? '' : 's'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-xs py-xs border-y border-border-line text-center">
              <div>
                <p className="font-price text-title-md text-main-text tabular-nums">{org.liveEventCount}</p>
                <p className="font-label text-label-sm text-secondary-text">Live Shows</p>
              </div>
              <div>
                <p className="font-price text-title-md text-main-text tabular-nums">{org.completedEventCount}</p>
                <p className="font-label text-label-sm text-secondary-text">Completed</p>
              </div>
              <div>
                <p className="font-price text-title-md text-main-text tabular-nums">
                  {org.ratingCount > 0 ? `${org.ratingAvg.toFixed(1)} ★` : 'New'}
                </p>
                <p className="font-label text-label-sm text-secondary-text tabular-nums">
                  {org.ratingCount > 0 ? `${org.ratingCount} review${org.ratingCount === 1 ? '' : 's'}` : 'Verified'}
                </p>
              </div>
            </div>

            {org.nextEvent && (
              <div className="p-xs rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-xs">
                <div className="min-w-0">
                  <p className="font-label text-label-sm uppercase text-purple-deep">Next Show</p>
                  <p className="font-label text-label-md text-main-text truncate">{org.nextEvent.title}</p>
                  <p className="font-body text-caption text-secondary-text tabular-nums truncate">
                    {org.nextEvent.dateDisplay}
                    {org.nextEvent.minAllInPriceInr === 0
                      ? ' • Free'
                      : ` • From ${formatInr(org.nextEvent.minAllInPriceInr)}`}
                  </p>
                </div>
                <Link
                  to={`/events/${org.nextEvent.slug}`}
                  className="min-h-[44px] px-sm rounded-md bg-vibrant-orange text-deep-navy font-label text-label-md inline-flex items-center shrink-0 hover:brightness-95"
                >
                  Book
                </Link>
              </div>
            )}

            <Link
              to={`/organizers/${org.userId}`}
              className="mt-auto font-label text-label-md text-purple-deep hover:text-electric-purple inline-flex items-center gap-micro"
            >
              <span>View Organizer Profile</span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                arrow_forward
              </span>
            </Link>
          </article>
        ))}
      </div>
    </section>
  );
}
