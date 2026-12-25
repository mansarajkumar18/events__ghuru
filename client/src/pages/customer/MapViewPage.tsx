import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { apiFetch } from '../../lib/api';
import { CITIES, useCity } from '../../context/CityContext';
import type { EventDoc } from '../../types';
import { formatInr } from '../../lib/format';
import { EventImage } from '../../components/ui/EventImage';
import { CardSkeleton, EmptyState, ErrorRetry } from '../../components/ui/StateViews';

const RADIUS_OPTIONS = [
  { value: '', label: 'Any distance' },
  { value: '5', label: 'Within 5 km' },
  { value: '15', label: 'Within 15 km' },
  { value: '30', label: 'Within 30 km' },
  { value: '50', label: 'Within 50 km' },
];

interface MarkerCluster {
  id: string;
  lat: number;
  lng: number;
  items: EventDoc[];
}

function clusterEvents(events: EventDoc[], map: L.Map | null, zoom: number): MarkerCluster[] {
  const valid = events.filter((e) => Number.isFinite(e.lat) && Number.isFinite(e.lng));
  if (!map || valid.length === 0) {
    return valid.map((e) => ({ id: e._id, lat: e.lat, lng: e.lng, items: [e] }));
  }

  const threshX = zoom >= 15 ? 28 : 66;
  const threshY = zoom >= 15 ? 22 : 34;
  const clusters: MarkerCluster[] = [];

  for (const ev of valid) {
    const pt = map.project([ev.lat, ev.lng], zoom);
    let matched: MarkerCluster | null = null;
    for (const cl of clusters) {
      const cpt = map.project([cl.lat, cl.lng], zoom);
      if (Math.abs(pt.x - cpt.x) <= threshX && Math.abs(pt.y - cpt.y) <= threshY) {
        matched = cl;
        break;
      }
    }
    if (matched) {
      matched.items.push(ev);
      matched.lat =
        matched.items.reduce((sum, item) => sum + item.lat, 0) / matched.items.length;
      matched.lng =
        matched.items.reduce((sum, item) => sum + item.lng, 0) / matched.items.length;
    } else {
      clusters.push({ id: ev._id, lat: ev.lat, lng: ev.lng, items: [ev] });
    }
  }
  return clusters;
}

export function MapViewPage() {
  const [params, setParams] = useSearchParams();
  const { city: ctxCity, setCity } = useCity();

  const urlCity = params.get('city');
  const activeCity = urlCity && CITIES.includes(urlCity) ? urlCity : ctxCity;

  const [events, setEvents] = useState<EventDoc[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(() => {
    const rawLat = params.get('lat');
    const rawLng = params.get('lng');
    const lat = rawLat ? Number(rawLat) : NaN;
    const lng = rawLng ? Number(rawLng) : NaN;
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  });
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [radiusKm, setRadiusKm] = useState('');
  const [mapZoom, setMapZoom] = useState(11);
  const [mapSeq, setMapSeq] = useState(0);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (urlCity && CITIES.includes(urlCity) && urlCity !== ctxCity) {
      setCity(urlCity);
    }
  }, [urlCity]);

  const loadEvents = () => {
    setLoading(true);
    setError('');
    const qs = new URLSearchParams();
    qs.set('city', activeCity);
    if (userCoords) {
      qs.set('userLat', String(userCoords.lat));
      qs.set('userLng', String(userCoords.lng));
      qs.set('sort', 'distance');
      if (radiusKm) qs.set('radiusKm', radiusKm);
    }

    apiFetch<{ events: EventDoc[] }>(`/events?${qs.toString()}`)
      .then((res) => {
        setEvents(res.events);
        setSelectedId((prev) =>
          prev && res.events.some((e) => e._id === prev) ? prev : res.events[0]?._id || null
        );
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load venue map'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadEvents();
  }, [activeCity, userCoords?.lat, userCoords?.lng, radiusKm]);

  const hasMapContainer = !loading && !error && events.length > 0;

  // Initialize Leaflet map when the map container mounts
  useEffect(() => {
    if (!hasMapContainer || !mapContainerRef.current || mapInstanceRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [13.05, 80.25],
      zoom: 11,
      zoomControl: true,
      scrollWheelZoom: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    userLayerRef.current = L.layerGroup().addTo(map);

    map.on('zoomend', () => {
      setMapZoom(map.getZoom());
      setMapSeq((n) => n + 1);
    });

    mapInstanceRef.current = map;
    setMapSeq((n) => n + 1);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      userLayerRef.current = null;
    };
  }, [hasMapContainer]);

  // Fit bounds when event list updates
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const valid = events.filter((e) => Number.isFinite(e.lat) && Number.isFinite(e.lng));
    if (valid.length === 0) return;

    const points: L.LatLngTuple[] = valid.map((e) => [e.lat, e.lng]);
    if (userCoords) points.push([userCoords.lat, userCoords.lng]);

    if (points.length === 1) {
      map.setView(points[0], 13, { animate: true });
    } else {
      map.fitBounds(L.latLngBounds(points), { padding: [44, 44], maxZoom: 14 });
    }
    setMapZoom(map.getZoom());
    setMapSeq((n) => n + 1);
    setTimeout(() => map.invalidateSize(), 60);
  }, [events, userCoords, hasMapContainer]);

  const clusters = useMemo(
    () => clusterEvents(events, mapInstanceRef.current, mapZoom),
    [events, mapZoom, mapSeq]
  );

  // Sync Leaflet markers & user location marker
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    const userLayer = userLayerRef.current;
    if (!map || !layer || !userLayer) return;

    layer.clearLayers();
    userLayer.clearLayers();

    if (userCoords) {
      const userMarker = L.circleMarker([userCoords.lat, userCoords.lng], {
        radius: 8,
        color: '#ffffff',
        weight: 3,
        fillColor: '#7C3AED',
        fillOpacity: 1,
      });
      userMarker.bindTooltip('Your location');
      userLayer.addLayer(userMarker);
    }

    clusters.forEach((cl) => {
      const isCluster = cl.items.length > 1;
      const isSelected = cl.items.some((i) => i._id === selectedId);
      const first = cl.items[0];
      const allIn = first.minAllInPriceInr ?? first.minPriceInr;
      const labelText = isCluster
        ? `${cl.items.length} venues`
        : allIn === 0
          ? 'Free'
          : formatInr(allIn);

      const pillClasses = isCluster
        ? 'bg-deep-navy text-card-surface border-2 border-electric-purple shadow-lg'
        : isSelected
          ? 'bg-electric-purple text-card-surface border-2 border-card-surface shadow-lg scale-110'
          : 'bg-card-surface text-deep-navy border border-deep-navy/20 shadow-md hover:border-electric-purple';

      const icon = L.divIcon({
        className: 'eg-map-pin-wrapper',
        html: `<div class="inline-flex items-center justify-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold tabular-nums transition-transform cursor-pointer ${pillClasses}">${labelText}</div>`,
        iconSize: [0, 0],
        iconAnchor: [34, 14],
      });

      const marker = L.marker([cl.lat, cl.lng], {
        icon,
        zIndexOffset: isSelected ? 500 : isCluster ? 200 : 100,
      });

      marker.on('click', () => {
        if (isCluster) {
          const allSamePoint = cl.items.every(
            (i) => Math.abs(i.lat - cl.lat) < 0.0005 && Math.abs(i.lng - cl.lng) < 0.0005
          );
          if (!allSamePoint) {
            map.fitBounds(L.latLngBounds(cl.items.map((i) => [i.lat, i.lng])), {
              padding: [56, 56],
              maxZoom: Math.min(map.getZoom() + 3, 16),
            });
            return;
          }
        }
        setSelectedId(first._id);
        cardRefs.current[first._id]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });

      layer.addLayer(marker);
    });
  }, [clusters, selectedId, userCoords]);

  const handleSelectEventCard = (ev: EventDoc) => {
    setSelectedId(ev._id);
    const map = mapInstanceRef.current;
    if (map && Number.isFinite(ev.lat) && Number.isFinite(ev.lng)) {
      map.panTo([ev.lat, ev.lng], { animate: true });
    }
  };

  const handleRequestLocation = () => {
    setGeoError('');
    if (!('geolocation' in navigator)) {
      setGeoError('Browser geolocation is not supported on this device.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setUserCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setCity('All');
        const next = new URLSearchParams(params);
        next.set('city', 'All');
        setParams(next, { replace: true });
      },
      () => {
        setLocating(false);
        setGeoError('Location permission denied or unavailable — showing events by selected city.');
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const clearLocation = () => {
    setUserCoords(null);
    setRadiusKm('');
    setGeoError('');
  };

  const selected = events.find((e) => e._id === selectedId) || events[0];

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-lg flex flex-col gap-md">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-main-text">
            Interactive Venue Map — {activeCity === 'All' ? 'India' : activeCity}
          </h1>
          <p className="font-body text-body-md text-muted-text">
            Explore real venue locations, click markers to preview pricing &amp; timings, or filter by distance from your location.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-xs">
          {!userCoords ? (
            <button
              type="button"
              onClick={handleRequestLocation}
              disabled={locating}
              className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md inline-flex items-center gap-xs hover:brightness-110 transition disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                my_location
              </span>
              {locating ? 'Locating...' : 'Use My Location'}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-xs">
              <select
                aria-label="Filter by radius"
                value={radiusKm}
                onChange={(e) => setRadiusKm(e.target.value)}
                className="min-h-[44px] px-sm rounded-md bg-card-surface border border-electric-purple font-label text-label-md text-main-text"
              >
                {RADIUS_OPTIONS.map((opt) => (
                  <option key={opt.value || 'ALL'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={clearLocation}
                className="min-h-[44px] px-sm rounded-md bg-purple-light text-electric-purple font-label text-label-md inline-flex items-center gap-micro"
              >
                <span>GPS Active</span>
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
          )}

          <Link
            to={`/explore?city=${encodeURIComponent(activeCity)}`}
            className="min-h-[44px] px-md rounded-md bg-card-surface border border-border-line font-label text-label-md inline-flex items-center gap-xs hover:border-electric-purple/40"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              grid_view
            </span>
            Grid View
          </Link>
        </div>
      </div>

      {geoError && (
        <div className="bg-warning/15 border border-warning/30 text-main-text rounded-md px-md py-sm font-body text-body-md flex items-center justify-between gap-sm">
          <span>{geoError}</span>
          <button
            type="button"
            onClick={() => setGeoError('')}
            className="font-label text-label-sm underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <CardSkeleton count={2} />
      ) : error ? (
        <ErrorRetry message={error} onRetry={loadEvents} />
      ) : events.length === 0 ? (
        <EmptyState
          icon="map"
          title={
            radiusKm && userCoords
              ? `No events within ${radiusKm} km of your location`
              : `No venues mapped in ${activeCity === 'All' ? 'selected area' : activeCity}`
          }
          message={
            radiusKm && userCoords
              ? 'Increase your distance radius or clear the radius filter to see more live venues.'
              : 'Try switching cities in the header to view live concerts, comedy shows, and workshops.'
          }
          ctaLabel={radiusKm ? 'Expand to Any Distance' : 'Explore All Cities'}
          onAction={() => {
            if (radiusKm) {
              setRadiusKm('');
            } else {
              setCity('All');
              const next = new URLSearchParams(params);
              next.set('city', 'All');
              setParams(next, { replace: true });
            }
          }}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-md items-start">
          {/* Thin-data / radius status strip */}
          <div className="lg:col-span-12 flex flex-wrap items-center justify-between gap-xs px-sm py-xs rounded-md bg-card-surface border border-border-line font-label text-label-sm text-secondary-text">
            <span className="tabular-nums text-main-text">
              Showing {events.length} live venue{events.length === 1 ? '' : 's'}
              {activeCity !== 'All' ? ` in ${activeCity}` : ' across India'}
              {userCoords && radiusKm ? ` within ${radiusKm} km` : ''}
            </span>
            <span>Hover or tap a venue card to sync its pin on the map</span>
          </div>

          {/* Left Synced List */}
          <div className="lg:col-span-5 flex flex-col gap-sm max-h-[600px] overflow-y-auto pr-xs order-2 lg:order-1">
            {events.map((ev) => (
              <button
                key={ev._id}
                ref={(el) => {
                  cardRefs.current[ev._id] = el;
                }}
                type="button"
                onMouseEnter={() => setSelectedId(ev._id)}
                onClick={() => handleSelectEventCard(ev)}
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
                    <div className="flex items-center justify-between gap-xs">
                      <span className="font-label text-label-sm uppercase text-electric-purple">
                        {ev.category}
                      </span>
                      {typeof ev.distanceKm === 'number' && (
                        <span className="font-label text-label-sm text-muted-text tabular-nums shrink-0">
                          {ev.distanceKm} km away
                        </span>
                      )}
                    </div>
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
                      <span className="font-label text-label-sm text-muted-text">
                        incl. fees &amp; GST
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>

          {/* Real Leaflet OpenStreetMap */}
          <div className="lg:col-span-7 flex flex-col gap-sm order-1 lg:order-2">
            <div className="relative z-0 rounded-lg overflow-hidden border border-border-line bg-card-surface shadow-md">
              <div ref={mapContainerRef} className="w-full h-[380px] md:h-[470px]" />
              <div className="px-sm py-xs bg-card-surface border-t border-border-line flex flex-wrap items-center justify-between gap-xs">
                <span className="font-label text-label-sm text-muted-text">
                  Showing {events.length} geocoded venue{events.length === 1 ? '' : 's'}
                  {userCoords ? ' • Distances calculated from your location' : ''}
                </span>
                <span className="font-label text-label-sm text-muted-text">
                  Pinch or click + / − to zoom clusters
                </span>
              </div>
            </div>

            {selected && (
              <div className="bg-card-surface rounded-lg p-md border border-border-line shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-sm">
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
                      {selected.venueName}, {selected.city} • {selected.dateDisplay}
                    </p>
                    <p className="font-price text-label-md text-main-text tabular-nums">
                      {(selected.minAllInPriceInr ?? selected.minPriceInr) === 0
                        ? 'Free Entry'
                        : `From ${formatInr(selected.minAllInPriceInr ?? selected.minPriceInr)} incl. fees & GST`}
                      {typeof selected.distanceKm === 'number'
                        ? ` • ${selected.distanceKm} km away`
                        : ''}
                    </p>
                  </div>
                </div>
                <Link
                  to={`/events/${selected.slug}`}
                  className="min-h-[44px] px-md rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg inline-flex items-center justify-center shrink-0 hover:brightness-95 transition"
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
