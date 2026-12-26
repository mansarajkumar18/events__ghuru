import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { EventDoc } from '../../types';
import { CITIES } from '../../context/CityContext';
import { formatInr } from '../../lib/format';
import { EventImage } from '../ui/EventImage';
import { SearchAutocompleteInput } from '../ui/SearchAutocompleteInput';
import { StatusPill } from '../ui/StatusPill';

export interface HomeMoodChip {
  label: string;
  query?: string;
  isNearMe?: boolean;
}

export const HOME_MOOD_CHIPS: HomeMoodChip[] = [
  { label: 'Tonight', query: 'timeBucket=TODAY' },
  { label: 'This Weekend', query: 'timeBucket=THIS_WEEKEND' },
  { label: 'Date Night', query: 'mood=Date+Night' },
  { label: 'Family Friendly', query: 'mood=Family+Friendly' },
  { label: 'Under ₹499', query: 'priceMax=499&priceMaxStrict=true' },
  { label: 'Free Events', query: 'freeOnly=true' },
  { label: 'Near Me', isNearMe: true },
];

export function HomeHeroSection({
  city,
  cityEventsCount,
  carouselPool,
  loading,
  searchText,
  onSearchTextChange,
  searchCity,
  onSearchCityChange,
  searchDate,
  onSearchDateChange,
  onSearchSubmit,
  onNearMeClick,
  nearMeState,
  onTrackHeroClick,
}: {
  city: string;
  cityEventsCount: number;
  carouselPool: EventDoc[];
  loading: boolean;
  searchText: string;
  onSearchTextChange: (value: string) => void;
  searchCity: string;
  onSearchCityChange: (city: string) => void;
  searchDate: string;
  onSearchDateChange: (bucket: string) => void;
  onSearchSubmit: (overrideQuery?: string) => void;
  onNearMeClick: () => void;
  nearMeState: { locating: boolean; message: string };
  onTrackHeroClick?: (event: EventDoc) => void;
}) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    setSlideIdx(0);
  }, [city, carouselPool.length]);

  useEffect(() => {
    if (carouselPool.length <= 1 || paused) return;
    if (
      typeof window !== 'undefined' &&
      (document.documentElement.getAttribute('data-reduced-motion') === 'true' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      return;
    }
    const timer = setInterval(() => {
      setSlideIdx((i) => (i + 1) % carouselPool.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [carouselPool.length, paused]);

  const activeSlide = carouselPool[slideIdx % Math.max(carouselPool.length, 1)];

  const handleCarouselKeyDown = (e: React.KeyboardEvent) => {
    if (carouselPool.length <= 1) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setPaused(true);
      setSlideIdx((i) => (i - 1 + carouselPool.length) % carouselPool.length);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setPaused(true);
      setSlideIdx((i) => (i + 1) % carouselPool.length);
    }
  };

  return (
    <section className="relative bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface overflow-hidden">
      {activeSlide?.coverImage && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-cover bg-center opacity-15 blur-2xl scale-110 pointer-events-none transition-all duration-500 motion-reduce:transition-none"
          style={{ backgroundImage: `url(${activeSlide.coverImage})` }}
        />
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-midnight/95 via-deep-navy/85 to-purple-deep/40 pointer-events-none"
      />

      <div className="relative z-10 max-w-container-max mx-auto px-sm md:px-md py-lg lg:py-2xl grid grid-cols-1 lg:grid-cols-12 gap-lg items-center">
        {/* Left: Honest Count Badge + Differentiator Headline + Natural Search + 7 Moods */}
        <div className="lg:col-span-7 flex flex-col gap-md">
          <span className="inline-flex items-center gap-micro px-sm py-micro rounded-full bg-card-surface/10 border border-card-surface/15 text-purple-light font-label text-label-sm uppercase w-fit min-h-[30px]">
            <span className="material-symbols-outlined text-[16px] text-vibrant-orange" aria-hidden="true">
              bolt
            </span>
            {loading ? (
              <span className="inline-block w-36 h-3.5 rounded bg-card-surface/20 animate-pulse" />
            ) : (
              <span className="tabular-nums">
                {cityEventsCount} Live Event{cityEventsCount === 1 ? '' : 's'} in{' '}
                {city === 'All' ? 'India' : city}
              </span>
            )}
          </span>

          <div>
            <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-card-surface tracking-tight">
              Discover Experiences. Create Memories.
            </h1>
            <p className="font-body text-body-lg text-purple-light max-w-xl mt-xs">
              Find amazing events, explore new experiences and book your next unforgettable moment
              with Event Ghuru — KYC-verified hosts, upfront all-in INR pricing, and instant QR passes.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSearchSubmit();
            }}
            className="bg-card-surface text-main-text rounded-lg p-sm shadow-lg flex flex-col gap-xs"
          >
            <div className="flex items-center gap-xs px-xs h-[46px] border-b border-border-line min-w-0">
              <span className="material-symbols-outlined text-[20px] text-secondary-text shrink-0" aria-hidden="true">
                search
              </span>
              <SearchAutocompleteInput
                value={searchText}
                onChange={onSearchTextChange}
                city={searchCity}
                placeholder='Search "comedy under 500", Anirudh, venues...'
                onPickQuery={(term) => onSearchSubmit(term)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-xs items-center">
              <div className="sm:col-span-4 flex items-center gap-xs px-xs min-h-[44px] sm:border-r border-border-line">
                <span className="material-symbols-outlined text-[20px] text-electric-purple shrink-0" aria-hidden="true">
                  location_on
                </span>
                <select
                  aria-label="Search city"
                  value={searchCity}
                  onChange={(e) => onSearchCityChange(e.target.value)}
                  className="w-full min-h-[44px] border-0 bg-transparent font-label text-label-md text-main-text focus:outline-none p-0"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c === 'All' ? 'All Cities' : c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-5 flex items-center gap-xs px-xs min-h-[44px]">
                <span className="material-symbols-outlined text-[20px] text-secondary-text shrink-0" aria-hidden="true">
                  calendar_today
                </span>
                <select
                  aria-label="Search date window"
                  value={searchDate}
                  onChange={(e) => onSearchDateChange(e.target.value)}
                  className="w-full min-h-[44px] border-0 bg-transparent font-label text-label-md text-main-text focus:outline-none p-0"
                >
                  <option value="THIS_WEEKEND">This Weekend</option>
                  <option value="TODAY">Tonight / Today</option>
                  <option value="TOMORROW">Tomorrow</option>
                  <option value="THIS_MONTH">This Month</option>
                  <option value="">Any Date</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  className="w-full min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:bg-purple-deep transition"
                >
                  Search
                </button>
              </div>
            </div>
          </form>

          {/* Mood Discovery Chips */}
          <div className="flex flex-col gap-xs">
            <div className="flex flex-wrap items-center gap-xs">
              <span className="font-label text-label-sm uppercase text-purple-light mr-xs">
                Quick moods:
              </span>
              {HOME_MOOD_CHIPS.map((m) =>
                m.isNearMe ? (
                  <button
                    key={m.label}
                    type="button"
                    onClick={onNearMeClick}
                    disabled={nearMeState.locating}
                    className="min-h-[44px] px-sm rounded-full bg-card-surface/15 text-card-surface border border-card-surface/20 font-label text-label-md inline-flex items-center gap-micro hover:bg-card-surface/25 transition disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      my_location
                    </span>
                    {nearMeState.locating ? 'Locating...' : m.label}
                  </button>
                ) : (
                  <Link
                    key={m.label}
                    to={`/explore?city=${encodeURIComponent(city)}&${m.query}`}
                    className="min-h-[44px] px-sm rounded-full bg-card-surface/15 text-card-surface font-label text-label-md inline-flex items-center hover:bg-card-surface/25 transition"
                  >
                    {m.label}
                  </Link>
                )
              )}
            </div>
            {nearMeState.message && (
              <p role="status" className="font-body text-body-sm text-purple-light">
                {nearMeState.message}
              </p>
            )}
          </div>

          {/* Primary & Secondary Hero CTAs */}
          <div className="flex flex-wrap items-center gap-sm pt-micro">
            <Link
              to={`/explore?city=${encodeURIComponent(city)}`}
              className="min-h-[48px] px-lg rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center gap-xs shadow-md hover:brightness-95 active:scale-[0.98] transition-all duration-150 motion-reduce:transition-none"
            >
              <span>Explore Events</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </Link>
            <a
              href="#upcoming-events"
              className="min-h-[48px] px-md rounded-md bg-card-surface/10 border border-card-surface/25 text-card-surface font-label text-label-lg inline-flex items-center gap-xs hover:bg-card-surface/20 active:scale-[0.98] transition-all duration-150 motion-reduce:transition-none"
            >
              <span>Discover What&apos;s Happening</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                south
              </span>
            </a>
          </div>
        </div>

        {/* Right: Cinematic Accessible Carousel */}
        <div
          role="region"
          aria-roledescription="carousel"
          aria-label="Featured live events"
          tabIndex={0}
          onKeyDown={handleCarouselKeyDown}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocusCapture={() => setPaused(true)}
          onBlurCapture={() => setPaused(false)}
          onTouchStart={() => setPaused(true)}
          className="lg:col-span-5 outline-none focus-visible:ring-2 focus-visible:ring-electric-purple rounded-lg"
        >
          {loading ? (
            <div className="bg-navy-surface/95 border border-card-surface/15 rounded-lg overflow-hidden shadow-lg">
              <div className="aspect-[16/10] eg-shimmer" />
              <div className="p-md space-y-sm">
                <div className="h-4 w-32 rounded bg-card-surface/15 animate-pulse" />
                <div className="h-6 w-3/4 rounded bg-card-surface/20 animate-pulse" />
                <div className="h-10 w-36 rounded-md bg-card-surface/15 animate-pulse" />
              </div>
            </div>
          ) : activeSlide ? (
            <div className="bg-navy-surface/95 border border-card-surface/15 rounded-lg overflow-hidden shadow-lg">
              <div className="relative">
                <Link
                  to={`/events/${activeSlide.slug}`}
                  onClick={() => onTrackHeroClick?.(activeSlide)}
                  className="block"
                >
                  <EventImage
                    key={activeSlide._id}
                    src={activeSlide.coverImage}
                    alt={`${activeSlide.title} — ${activeSlide.venueName}, ${activeSlide.city}`}
                    category={activeSlide.category}
                    eager
                    imgClassName="eg-hero-zoom"
                    sizes="(min-width: 1024px) 42vw, 100vw"
                  />
                </Link>
                <div className="absolute top-sm left-sm flex items-center gap-xs pointer-events-none">
                  <span className="px-sm py-micro rounded-full bg-electric-purple text-card-surface font-label text-label-sm uppercase shadow-sm">
                    {activeSlide.featured ? 'Featured' : activeSlide.category}
                  </span>
                </div>

                {carouselPool.length > 1 && (
                  <div className="absolute top-sm right-sm flex items-center gap-micro">
                    <button
                      type="button"
                      aria-label="Previous featured event"
                      onClick={() =>
                        setSlideIdx((i) => (i - 1 + carouselPool.length) % carouselPool.length)
                      }
                      className="w-[44px] h-[44px] rounded-full bg-deep-navy/85 text-card-surface hover:bg-electric-purple inline-flex items-center justify-center transition"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        chevron_left
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label="Next featured event"
                      onClick={() => setSlideIdx((i) => (i + 1) % carouselPool.length)}
                      className="w-[44px] h-[44px] rounded-full bg-deep-navy/85 text-card-surface hover:bg-electric-purple inline-flex items-center justify-center transition"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        chevron_right
                      </span>
                    </button>
                  </div>
                )}
              </div>

              <div className="p-md flex flex-col gap-xs">
                <div className="flex flex-wrap items-center justify-between gap-xs">
                  <div className="flex flex-wrap items-center gap-xs min-w-0">
                    <span className="font-label text-label-sm uppercase text-purple-light truncate tabular-nums">
                      {activeSlide.dateDisplay} • {activeSlide.city}
                    </span>
                    {activeSlide.organizerVerified && (
                      <StatusPill label="KYC Verified" tone="success" surface="dark" />
                    )}
                  </div>
                  {carouselPool.length > 1 && (
                    <div className="flex items-center gap-1.5 shrink-0" role="tablist" aria-label="Featured slides">
                      <button
                        type="button"
                        aria-label={paused ? 'Resume slide rotation' : 'Pause slide rotation'}
                        aria-pressed={paused}
                        onClick={() => setPaused((p) => !p)}
                        className="w-7 h-7 rounded-full bg-deep-navy text-purple-light hover:text-card-surface inline-flex items-center justify-center transition mr-micro"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          {paused ? 'play_arrow' : 'pause'}
                        </span>
                      </button>
                      {carouselPool.map((item, idx) => {
                        const isActive = idx === slideIdx % carouselPool.length;
                        return (
                          <button
                            key={item._id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            aria-label={`Slide ${idx + 1} of ${carouselPool.length}: ${item.title}`}
                            onClick={() => setSlideIdx(idx)}
                            className={`h-2.5 rounded-full transition-all ${
                              isActive ? 'w-6 bg-card-surface' : 'w-2.5 bg-card-surface/35 hover:bg-card-surface/60'
                            }`}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>

                <Link
                  to={`/events/${activeSlide.slug}`}
                  onClick={() => onTrackHeroClick?.(activeSlide)}
                  className="font-headline text-title-md text-card-surface hover:text-purple-light transition line-clamp-1"
                >
                  {activeSlide.title}
                </Link>
                <p className="font-body text-label-md text-purple-light truncate">
                  {activeSlide.venueName}, {activeSlide.city}
                </p>

                <div className="pt-xs flex items-center justify-between gap-sm">
                  <div>
                    <span className="font-price text-title-md text-card-surface tabular-nums block">
                      {(activeSlide.minAllInPriceInr ?? activeSlide.minPriceInr) === 0
                        ? 'Free Entry'
                        : `From ${formatInr(activeSlide.minAllInPriceInr ?? activeSlide.minPriceInr)}`}
                    </span>
                    {(activeSlide.minAllInPriceInr ?? activeSlide.minPriceInr) > 0 && (
                      <span className="font-label text-label-sm text-purple-light">
                        All-in incl. fees &amp; GST
                      </span>
                    )}
                  </div>
                  <Link
                    to={`/events/${activeSlide.slug}`}
                    onClick={() => onTrackHeroClick?.(activeSlide)}
                    className="min-h-[44px] px-md rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center hover:brightness-95 transition shrink-0"
                  >
                    {(activeSlide.minAllInPriceInr ?? activeSlide.minPriceInr) === 0
                      ? 'Book Free Pass'
                      : 'Book Tickets'}
                  </Link>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
