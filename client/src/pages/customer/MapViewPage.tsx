import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useCity } from '../../context/CityContext';
import type { EventDoc } from '../../types';
import { formatInr } from '../../lib/format';
import { EventImage } from '../../components/ui/EventImage';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';

export function MapViewPage() {
  const { city } = useCity();
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadEvents = () => {
    setLoading(true);
    setError('');
    apiFetch<{ events: EventDoc[] }>(`/events?city=${encodeURIComponent(city)}`)
      .then((res) => {
        setEvents(res.events);
        if (res.events[0]) setSelectedId(res.events[0]._id);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load venue map'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadEvents();
  }, [city]);

  const selected = events.find((e) => e._id === selectedId) || events[0];

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-lg flex flex-col gap-md">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Events Near You — Interactive Map
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Click a venue pin to preview timings, distance &amp; instant ticket pricing.
          </p>
        </div>
        <Link
          to="/explore"
          className="min-h-[44px] px-md rounded-md bg-card-surface border border-border-line font-label text-label-md inline-flex items-center gap-xs"
        >
          <span className="material-symbols-outlined text-[18px]">grid_view</span>
          Grid View
        </Link>
      </div>

      {loading ? (
        <CardSkeleton count={2} />
      ) : error ? (
        <ErrorRetry message={error} onRetry={loadEvents} />
      ) : events.length === 0 ? (
        <EmptyState
          icon="map"
          title={`No venues mapped in ${city}`}
          message="Try switching cities to see upcoming concerts, comedy shows, and workshops."
          ctaLabel="Explore All Cities"
          ctaTo="/explore"
        />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-md">
        {/* Left List */}
        <div className="lg:col-span-5 flex flex-col gap-sm max-h-[620px] overflow-y-auto pr-xs">
          {events.map((ev) => (
            <button
              key={ev._id}
              type="button"
              onClick={() => setSelectedId(ev._id)}
              className={`text-left bg-card-surface rounded-lg p-sm border transition flex gap-sm ${
                selected?._id === ev._id
                  ? 'border-electric-purple ring-2 ring-electric-purple/20'
                  : 'border-border-line hover:border-electric-purple/40'
              }`}
            >
              <div className="w-24 rounded-md overflow-hidden shrink-0">
                <EventImage
                  src={ev.coverImage}
                  alt={ev.title}
                  category={ev.category}
                  sizes="96px"
                />
              </div>
              <div className="flex flex-col justify-between min-w-0 flex-1">
                <div>
                  <span className="font-label text-label-sm uppercase text-electric-purple">
                    {ev.category}
                  </span>
                  <h2 className="font-title text-label-lg text-main-text truncate">{ev.title}</h2>
                  <p className="font-body text-label-md text-muted-text truncate">
                    {ev.venueName}, {ev.city}
                  </p>
                </div>
                <div className="flex items-baseline gap-xs">
                  <span className="font-price text-price-md text-main-text tabular-nums">
                    {(ev.minAllInPriceInr ?? ev.minPriceInr) === 0
                      ? 'Free'
                      : `From ${formatInr(ev.minAllInPriceInr ?? ev.minPriceInr)}`}
                  </span>
                  {(ev.minAllInPriceInr ?? ev.minPriceInr) > 0 && (
                    <span className="font-label text-label-sm text-muted-text">incl. fees &amp; GST</span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Interactive Stylized City Venue Map */}
        <div className="lg:col-span-7 relative rounded-lg overflow-hidden border border-border-line bg-deep-navy min-h-[520px] flex flex-col justify-between p-md">
          {/* Grid background */}
          <div
            className="absolute inset-0 opacity-20 pointer-events-none"
            style={{
              backgroundImage:
                'radial-gradient(#7C3AED 1px, transparent 1px), linear-gradient(to right, rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.08) 1px, transparent 1px)',
              backgroundSize: '24px 24px, 64px 64px, 64px 64px',
            }}
          />

          <div className="relative z-10 flex items-center justify-between">
            <span className="px-sm py-micro rounded-full bg-navy-surface text-card-surface font-label text-label-sm border border-card-surface/15">
              <span className="material-symbols-outlined text-[16px] text-vibrant-orange mr-micro">
                my_location
              </span>
              {city === 'All' ? 'Pan-India Hubs' : `${city} Metro Grid`}
            </span>
            <span className="px-sm py-micro rounded-full bg-navy-surface text-purple-light font-label text-label-sm tabular-nums">
              {events.length} Active Venues
            </span>
          </div>

          {/* Interactive Pins */}
          <div className="relative z-10 flex-1 my-md">
            {events.map((ev, idx) => {
              const top = 15 + ((idx * 23) % 65);
              const left = 12 + ((idx * 29) % 72);
              const active = selected?._id === ev._id;
              return (
                <button
                  key={ev._id}
                  type="button"
                  onClick={() => setSelectedId(ev._id)}
                  style={{ top: `${top}%`, left: `${left}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 px-sm py-micro rounded-full font-label text-label-sm shadow-lg transition-transform tabular-nums ${
                    active
                      ? 'bg-vibrant-orange text-deep-navy scale-110 z-20 ring-4 ring-vibrant-orange/30'
                      : 'bg-card-surface text-deep-navy hover:scale-105 z-10'
                  }`}
                >
                  {(ev.minAllInPriceInr ?? ev.minPriceInr) === 0
                    ? 'Free'
                    : formatInr(ev.minAllInPriceInr ?? ev.minPriceInr)}
                </button>
              );
            })}
          </div>

          {/* Selected Pin Card */}
          {selected && (
            <div className="relative z-10 bg-card-surface rounded-lg p-md border border-border-line shadow-xl flex flex-col sm:flex-row items-center justify-between gap-sm">
              <div className="flex items-center gap-sm min-w-0">
                <div className="w-20 rounded-md overflow-hidden shrink-0">
                  <EventImage
                    src={selected.coverImage}
                    alt={selected.title}
                    category={selected.category}
                    sizes="80px"
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="font-title text-title-md text-main-text truncate">
                    {selected.title}
                  </h3>
                  <p className="font-body text-body-md text-muted-text truncate">
                    {selected.venueName} • {selected.dateDisplay}
                  </p>
                </div>
              </div>
              <Link
                to={`/events/${selected.slug}`}
                className="min-h-[44px] px-md rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center shrink-0"
              >
                Book Now
              </Link>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
