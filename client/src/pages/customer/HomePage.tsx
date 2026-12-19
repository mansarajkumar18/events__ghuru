import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity, CITIES } from '../../context/CityContext';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc } from '../../types';
import { EventCard } from '../../components/ui/EventCard';
import { EventImage } from '../../components/ui/EventImage';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';
import { formatInr } from '../../lib/format';

const MOOD_CHIPS = [
  { label: 'Tonight', query: 'mood=Tonight' },
  { label: 'This Weekend', query: 'mood=This+Weekend' },
  { label: 'Under ₹499', query: 'priceMax=499' },
  { label: 'Date Night', query: 'mood=Date+Night' },
  { label: 'Family Friendly', query: 'mood=Family+Friendly' },
  { label: 'Free Events', query: 'freeOnly=true' },
];

const CATEGORIES = [
  { name: 'Concerts', icon: 'music_note', desc: 'Live stadium & indie shows' },
  { name: 'Comedy', icon: 'theater_comedy', desc: 'Stand-up specials & improv' },
  { name: 'Food Festivals', icon: 'restaurant', desc: 'Pop-ups, tastings & trucks' },
  { name: 'Sports', icon: 'sports_cricket', desc: 'Screenings & tournaments' },
  { name: 'Workshops', icon: 'palette', desc: 'Pottery, art & hands-on craft' },
  { name: 'Tech & Meetups', icon: 'terminal', desc: 'AI summits & dev talks' },
];

export function HomePage() {
  const { city, setCity } = useCity();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [events, setEvents] = useState<EventDoc[]>([]);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchText, setSearchText] = useState('');
  const [searchCity, setSearchCity] = useState(city === 'All' ? 'Chennai' : city);
  const [searchDate, setSearchDate] = useState('THIS_WEEKEND');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [evRes, wishRes] = await Promise.all([
        apiFetch<{ events: EventDoc[] }>(`/events?city=${encodeURIComponent(city)}`),
        user
          ? apiFetch<{ wishlistIds: string[] }>('/users/wishlist').catch(() => ({ wishlistIds: [] }))
          : Promise.resolve({ wishlistIds: [] }),
      ]);
      setEvents(evRes.events);
      setWishlistIds(wishRes.wishlistIds);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch events');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSearchCity(city === 'All' ? 'Chennai' : city);
    loadData();
  }, [city, user?.id]);

  const handleToggleWishlist = async (eventId: string) => {
    if (!user) {
      navigate('/login?returnTo=%2F');
      return;
    }
    const res = await apiFetch<{ saved: boolean }>(`/users/wishlist/${eventId}`, { method: 'POST' });
    setWishlistIds((prev) =>
      res.saved ? [...prev, eventId] : prev.filter((id) => id !== eventId)
    );
  };

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setCity(searchCity);
    const params = new URLSearchParams();
    if (searchText.trim()) params.set('q', searchText.trim());
    params.set('city', searchCity);
    if (searchDate) params.set('timeBucket', searchDate);
    navigate(`/search?${params.toString()}`);
  };

  const featured = events.find((e) => e.featured) || events[0];
  const picked = events.slice(0, 3);
  const trending = events.filter((e) => e.trending).slice(0, 3);

  return (
    <div>
      {/* HERO SECTION */}
      <section className="relative bg-gradient-to-br from-deep-navy via-navy-surface to-electric-purple text-card-surface overflow-hidden">
        {featured && (
          <div className="absolute inset-y-0 right-0 w-full lg:w-1/2 opacity-35 lg:opacity-55 pointer-events-none">
            <EventImage
              src={featured.coverImage}
              alt=""
              category={featured.category}
              eager
              sizes="(min-width: 1024px) 50vw, 100vw"
              aspectClass="h-full"
              className="w-full h-full"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-deep-navy via-deep-navy/80 to-transparent" />
          </div>
        )}

        <div className="relative z-10 max-w-container-max mx-auto px-sm md:px-md py-xl lg:py-2xl flex flex-col gap-md">
          <div className="max-w-2xl flex flex-col gap-sm">
            <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-card-surface/10 text-purple-light font-label text-label-sm uppercase w-fit min-h-[28px]">
              <span className="material-symbols-outlined text-[16px] text-vibrant-orange" aria-hidden="true">bolt</span>
              {loading ? (
                <span className="inline-block w-36 h-3.5 rounded bg-card-surface/20 animate-pulse" />
              ) : (
                `${events.length} Live Event${events.length === 1 ? '' : 's'} in ${city === 'All' ? 'India' : city}`
              )}
            </span>
            <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-card-surface">
              Discover. Book. Experience.
            </h1>
            <p className="font-body text-body-lg text-purple-light max-w-xl">
              Concerts, comedy, food festivals, sports and workshops happening near you. Instant QR
              tickets in 3 taps.
            </p>
          </div>

          {/* LARGE WHITE SEARCH CARD */}
          <form
            onSubmit={handleHeroSearch}
            className="bg-card-surface text-main-text rounded-lg p-xs md:p-sm shadow-[0_8px_30px_rgba(11,16,38,0.24)] grid grid-cols-1 md:grid-cols-12 gap-xs items-center max-w-5xl"
          >
            <div className="md:col-span-5 flex items-center gap-xs px-sm h-[52px] border-b md:border-b-0 md:border-r border-border-line">
              <span className="material-symbols-outlined text-[20px] text-muted-text">search</span>
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search Anirudh, comedy, food fest..."
                aria-label="Search events"
                className="w-full border-0 bg-transparent text-body-md text-main-text placeholder:text-muted-text focus:outline-none p-0"
              />
            </div>
            <div className="md:col-span-2 flex items-center gap-xs px-sm h-[52px] border-b md:border-b-0 md:border-r border-border-line">
              <span className="material-symbols-outlined text-[20px] text-electric-purple shrink-0">
                location_on
              </span>
              <select
                aria-label="City"
                value={searchCity}
                onChange={(e) => setSearchCity(e.target.value)}
                className="w-full border-0 bg-transparent font-label text-label-lg text-main-text focus:outline-none p-0"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c === 'All' ? 'All Cities' : c}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3 flex items-center gap-xs px-sm h-[52px]">
              <span className="material-symbols-outlined text-[20px] text-muted-text shrink-0">
                calendar_today
              </span>
              <select
                aria-label="Date"
                value={searchDate}
                onChange={(e) => setSearchDate(e.target.value)}
                className="w-full border-0 bg-transparent font-label text-label-lg text-main-text focus:outline-none p-0"
              >
                <option value="THIS_WEEKEND">This Weekend</option>
                <option value="TONIGHT">Tonight</option>
                <option value="THIS_MONTH">This Month</option>
                <option value="">Any Date</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                className="w-full min-h-[48px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition"
              >
                Search
              </button>
            </div>
          </form>

          {/* QUICK MOOD CHIPS */}
          <div className="flex flex-wrap items-center gap-xs pt-micro">
            <span className="font-label text-label-sm uppercase text-purple-light mr-xs">
              Quick moods:
            </span>
            {MOOD_CHIPS.map((m) => (
              <Link
                key={m.label}
                to={`/explore?${m.query}`}
                className="min-h-[40px] px-sm rounded-full bg-card-surface/15 text-card-surface font-label text-label-md inline-flex items-center hover:bg-card-surface/25 transition"
              >
                {m.label}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* TRUST STRIP */}
      <section className="bg-card-surface border-b border-border-line">
        <div className="max-w-container-max mx-auto px-sm md:px-md py-sm grid grid-cols-2 lg:grid-cols-4 gap-sm">
          <div className="flex items-center gap-xs">
            <span className="material-symbols-outlined text-[20px] text-electric-purple">verified</span>
            <span className="font-label text-label-lg text-main-text">Verified Organizers</span>
          </div>
          <div className="flex items-center gap-xs">
            <span className="material-symbols-outlined text-[20px] text-success">lock</span>
            <span className="font-label text-label-lg text-main-text">
              Secure UPI &amp; Card Payments
            </span>
          </div>
          <div className="flex items-center gap-xs">
            <span className="material-symbols-outlined text-[20px] text-electric-purple">
              qr_code_2
            </span>
            <span className="font-label text-label-lg text-main-text">Instant QR Tickets</span>
          </div>
          <div className="flex items-center gap-xs">
            <span className="material-symbols-outlined text-[20px] text-success">
              currency_rupee
            </span>
            <span className="font-label text-label-lg text-main-text">Easy 24-hr Refunds</span>
          </div>
        </div>
      </section>

      <div className="max-w-container-max mx-auto px-sm md:px-md flex flex-col gap-xl pt-xl">
        {error && <ErrorRetry message={error} onRetry={loadData} />}

        {/* UPCOMING / RECOMMENDED EVENTS */}
        <section className="flex flex-col gap-md">
          <div className="flex items-end justify-between gap-sm">
            <div>
              <h2 className="font-headline text-headline-lg text-main-text">
                {user
                  ? `Recommended for you in ${city === 'All' ? 'India' : city}`
                  : `Upcoming in ${city === 'All' ? 'India' : city}`}
              </h2>
              <p className="font-body text-body-md text-muted-text">
                {user
                  ? 'Based on your saved city and interests'
                  : 'Curated from live upcoming events across categories'}
              </p>
            </div>
            <Link
              to="/explore"
              className="font-label text-label-lg text-electric-purple hover:underline shrink-0"
            >
              View all →
            </Link>
          </div>

          {loading ? (
            <CardSkeleton count={3} />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md items-stretch">
              {picked.map((ev) => (
                <EventCard
                  key={ev._id}
                  event={ev}
                  wishlisted={wishlistIds.includes(ev._id)}
                  onToggleWishlist={handleToggleWishlist}
                />
              ))}
            </div>
          )}
        </section>

        {/* POPULAR CATEGORIES */}
        <section className="flex flex-col gap-md">
          <div className="flex items-end justify-between">
            <div>
              <h2 className="font-headline text-headline-lg text-main-text">Popular Categories</h2>
              <p className="font-body text-body-md text-muted-text">
                Jump straight into the vibe you are looking for
              </p>
            </div>
            <Link to="/categories" className="font-label text-label-lg text-electric-purple hover:underline">
              All categories →
            </Link>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-sm">
            {CATEGORIES.map((cat) => (
              <Link
                key={cat.name}
                to={`/explore?category=${encodeURIComponent(cat.name)}`}
                className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-xs hover:border-electric-purple/40 hover:-translate-y-0.5 transition-all shadow-[0_8px_30px_rgba(11,16,38,0.04)]"
              >
                <span className="w-11 h-11 rounded-md bg-purple-light text-electric-purple inline-flex items-center justify-center">
                  <span className="material-symbols-outlined text-[22px]">{cat.icon}</span>
                </span>
                <span className="font-title text-title-md text-main-text">{cat.name}</span>
                <span className="font-body text-label-md text-muted-text">{cat.desc}</span>
              </Link>
            ))}
          </div>
        </section>

        {/* FEATURED SPOTLIGHT BANNER */}
        {featured && (
          <section className="relative rounded-lg overflow-hidden bg-gradient-to-r from-deep-navy via-navy-surface to-electric-purple text-card-surface border border-navy-surface p-lg md:p-xl grid grid-cols-1 lg:grid-cols-12 gap-lg items-center">
            <div className="lg:col-span-7 flex flex-col gap-sm">
              <span className="px-sm py-micro rounded-full bg-electric-purple text-card-surface font-label text-label-sm uppercase w-fit">
                Featured Headliner
              </span>
              <h2 className="font-headline text-headline-lg text-card-surface">
                {featured.title}
              </h2>
              <p className="font-body text-body-lg text-purple-light">{featured.subtitle}</p>
              <p className="font-label text-label-md text-card-surface/90 tabular-nums">
                {featured.dateDisplay} • {featured.venueName}, {featured.city}
              </p>
              <div className="flex flex-wrap items-center gap-sm pt-xs">
                <Link
                  to={`/events/${featured.slug}`}
                  className="min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center hover:brightness-95"
                >
                  {(featured.minAllInPriceInr ?? featured.minPriceInr) === 0
                    ? 'Book Free Pass'
                    : `Book Tickets • From ${formatInr(featured.minAllInPriceInr ?? featured.minPriceInr)}`}
                </Link>
                <Link
                  to={`/events/${featured.slug}/seats`}
                  className="min-h-[48px] px-md rounded-md bg-card-surface/10 border border-card-surface/20 text-card-surface font-label text-label-lg inline-flex items-center hover:bg-card-surface/20"
                >
                  Preview Seat Map
                </Link>
              </div>
              {(featured.minAllInPriceInr ?? featured.minPriceInr) > 0 && (
                <p className="font-label text-label-sm text-purple-light/85">
                  All-in starting price incl. fees &amp; GST
                </p>
              )}
            </div>
            <div className="lg:col-span-5 rounded-lg overflow-hidden border border-card-surface/15">
              <EventImage
                src={featured.coverImage}
                alt={featured.title}
                category={featured.category}
                sizes="(min-width: 1024px) 42vw, 100vw"
              />
            </div>
          </section>
        )}

        {/* TRENDING THIS WEEKEND */}
        {trending.length > 0 && (
          <section className="flex flex-col gap-md">
            <div className="flex items-end justify-between">
              <div>
                <h2 className="font-headline text-headline-lg text-main-text">
                  Trending This Weekend
                </h2>
                <p className="font-body text-body-md text-muted-text">
                  Fast-filling shows with the highest booking velocity
                </p>
              </div>
              <Link to="/map" className="font-label text-label-lg text-electric-purple hover:underline">
                Open Map View →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
              {trending.map((ev) => (
                <EventCard
                  key={ev._id}
                  event={ev}
                  wishlisted={wishlistIds.includes(ev._id)}
                  onToggleWishlist={handleToggleWishlist}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
