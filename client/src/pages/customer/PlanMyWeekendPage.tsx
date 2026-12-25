import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { CITIES, useCity } from '../../context/CityContext';
import type { EventDoc } from '../../types';
import { formatInr } from '../../lib/format';
import { StatusPill } from '../../components/ui/StatusPill';
import { EventImage } from '../../components/ui/EventImage';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';

const PRESETS = [
  { label: 'Date night under ₹1,500', mood: 'Date Night', budget: 1500, groupSize: 2 },
  { label: 'Family Sunday', mood: 'Family Friendly', budget: 1200, groupSize: 4 },
  { label: 'Friends comedy & music', mood: 'Comedy', budget: 1000, groupSize: 3 },
];

const MOODS = ['Any Mood', 'Concerts', 'Comedy', 'Date Night', 'Family Friendly', 'Workshops', 'Tech & Meetups'];

interface BuiltPlan {
  id: string;
  label: string;
  tone: 'purple' | 'success' | 'info';
  event: EventDoc;
  perPersonInr: number;
  groupTotalInr: number;
  reason: string;
}

export function PlanMyWeekendPage() {
  const { city } = useCity();
  const [events, setEvents] = useState<EventDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [pickedCity, setPickedCity] = useState(city);
  const [mood, setMood] = useState('Any Mood');
  const [budgetPerPerson, setBudgetPerPerson] = useState(1800);
  const [groupSize, setGroupSize] = useState(2);

  useEffect(() => {
    setLoading(true);
    apiFetch<{ events: EventDoc[] }>('/events?city=All&limit=40')
      .then((res) => setEvents(res.events || []))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load events for planning'))
      .finally(() => setLoading(false));
  }, []);

  const { plans, note } = useMemo<{ plans: BuiltPlan[]; note: string | null }>(() => {
    const cityPool =
      pickedCity === 'All' ? events : events.filter((e) => e.city === pickedCity);

    const matchesMood = (ev: EventDoc) => {
      if (mood === 'Any Mood') return true;
      return ev.category === mood || ev.moodTags.includes(mood);
    };

    const strictFits = cityPool.filter((ev) => {
      const price = ev.minAllInPriceInr ?? ev.minPriceInr;
      return matchesMood(ev) && price <= budgetPerPerson;
    });

    let working = strictFits;
    let fallbackNote: string | null = null;

    if (working.length < 3) {
      const wider = [
        ...strictFits,
        ...cityPool.filter((e) => !strictFits.some((x) => x._id === e._id)),
        ...events.filter((e) => e.city !== pickedCity && !strictFits.some((x) => x._id === e._id)),
      ];
      if (strictFits.length === 0) {
        fallbackNote = `No exact match in ${pickedCity === 'All' ? 'India' : pickedCity} for ${mood} under ${formatInr(budgetPerPerson)}/person. Showing closest real alternatives.`;
      } else {
        fallbackNote = `Only ${strictFits.length} exact match${strictFits.length === 1 ? '' : 'es'} in ${pickedCity === 'All' ? 'India' : pickedCity} under ${formatInr(budgetPerPerson)}/person — padded with closest live picks.`;
      }
      working = wider;
    }

    if (working.length === 0) return { plans: [], note: fallbackNote };

    const byPriceAsc = working.slice().sort((a, b) => (a.minAllInPriceInr ?? a.minPriceInr) - (b.minAllInPriceInr ?? b.minPriceInr));
    const bestFit = working[0];
    const budgetPick = byPriceAsc.find((e) => e._id !== bestFit._id) || byPriceAsc[0];
    const premiumPick =
      byPriceAsc
        .slice()
        .reverse()
        .find((e) => e._id !== bestFit._id && e._id !== budgetPick._id) || null;

    const chosen: Array<{ ev: EventDoc; label: string; tone: BuiltPlan['tone'] }> = [
      { ev: bestFit, label: 'Best Fit', tone: 'purple' },
    ];
    if (budgetPick && budgetPick._id !== bestFit._id) {
      chosen.push({ ev: budgetPick, label: 'Budget Friendly', tone: 'success' });
    }
    if (premiumPick) {
      chosen.push({ ev: premiumPick, label: 'Premium Pick', tone: 'info' });
    }

    const built = chosen.map(({ ev, label, tone }) => {
      const perPersonInr = ev.minAllInPriceInr ?? ev.minPriceInr;
      const fitsBudget = perPersonInr <= budgetPerPerson;
      const reason = `${fitsBudget ? 'Fits budget' : 'Slightly above cap'} • ${
        ev.organizerVerified ? 'KYC-verified host' : 'Listed organizer'
      } • ${ev.city}`;
      return {
        id: `${label}-${ev._id}`,
        label,
        tone,
        event: ev,
        perPersonInr,
        groupTotalInr: perPersonInr * groupSize,
        reason,
      };
    });

    return { plans: built, note: fallbackNote };
  }, [events, pickedCity, mood, budgetPerPerson, groupSize]);

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-xl eg-page-enter">
      <div>
        <span className="px-sm py-micro rounded-full bg-purple-light text-purple-deep font-label text-label-sm uppercase">
          Ghuru Plan • Rule-Based Engine
        </span>
        <h1 className="font-headline text-headline-lg text-main-text mt-xs">Plan My Weekend</h1>
        <p className="font-body text-body-md text-secondary-text max-w-2xl">
          Pick your city, mood, budget per person, and group size. We build up to 3 real outing plans from verified live events — zero invented venues or fake prices.
        </p>
      </div>

      {/* One-tap presets + controls */}
      <section className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg shadow-sm flex flex-col gap-md">
        <div className="flex flex-wrap items-center gap-xs">
          <span className="font-label text-label-sm uppercase text-secondary-text mr-micro">Presets:</span>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setMood(p.mood);
                setBudgetPerPerson(p.budget);
                setGroupSize(p.groupSize);
              }}
              className="min-h-[38px] px-sm rounded-full bg-page-bg border border-border-line font-label text-label-sm text-main-text hover:border-electric-purple"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-md items-end">
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-sm uppercase text-secondary-text">City</span>
            <select
              value={pickedCity}
              onChange={(e) => setPickedCity(e.target.value)}
              className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c === 'All' ? 'All Cities' : c}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-sm uppercase text-secondary-text">Mood / Category</span>
            <select
              value={mood}
              onChange={(e) => setMood(e.target.value)}
              className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md"
            >
              {MOODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-sm uppercase text-secondary-text tabular-nums">
              Budget / Person: {formatInr(budgetPerPerson)}
            </span>
            <input
              type="range"
              min={0}
              max={5000}
              step={250}
              value={budgetPerPerson}
              onChange={(e) => setBudgetPerPerson(Number(e.target.value))}
              className="min-h-[44px] accent-electric-purple"
            />
          </label>

          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-sm uppercase text-secondary-text">Group Size</span>
            <input
              type="number"
              min={1}
              max={12}
              value={groupSize}
              onChange={(e) => setGroupSize(Math.min(12, Math.max(1, Number(e.target.value) || 1)))}
              className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md tabular-nums"
            />
          </label>
        </div>
      </section>

      {error && <ErrorRetry message={error} onRetry={() => window.location.reload()} />}

      {note && (
        <div className="px-md py-sm rounded-md bg-purple-light/55 border border-electric-purple/25 font-body text-body-sm text-purple-deep">
          {note}
        </div>
      )}

      {loading ? (
        <CardSkeleton count={3} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-md">
          {plans.map((plan) => (
            <article
              key={plan.id}
              className="bg-card-surface border border-border-line rounded-lg overflow-hidden shadow-md flex flex-col"
            >
              <div className="relative">
                <EventImage src={plan.event.coverImage} alt={plan.event.title} category={plan.event.category} />
                <div className="absolute top-sm left-sm">
                  <StatusPill label={plan.label} tone={plan.tone} surface="dark" />
                </div>
              </div>
              <div className="p-md flex flex-col gap-sm flex-1">
                <div>
                  <h2 className="font-title text-title-md text-main-text line-clamp-2">{plan.event.title}</h2>
                  <p className="font-body text-body-sm text-secondary-text mt-micro">{plan.reason}</p>
                </div>

                {/* Timeline */}
                <ol className="space-y-xs border-l-2 border-purple-light pl-sm font-body text-body-sm text-secondary-text">
                  <li>
                    <strong className="text-main-text">Arrive:</strong> Allow ~45 min transit/entry to {plan.event.venueName} (estimate)
                  </li>
                  <li>
                    <strong className="text-main-text">Main Event:</strong> {plan.event.dateDisplay}
                  </li>
                  <li>
                    <strong className="text-main-text">After / Food:</strong> Explore cafés &amp; dining around {plan.event.neighborhood || plan.event.city} (pay directly at venue)
                  </li>
                </ol>

                <div className="mt-auto pt-sm border-t border-border-line flex flex-col gap-xs">
                  <div className="flex items-baseline justify-between tabular-nums">
                    <span className="font-label text-label-sm text-secondary-text">
                      Est. Ticket Total ({groupSize}×)
                    </span>
                    <span className="font-price text-title-md text-main-text">
                      {plan.groupTotalInr === 0 ? 'Free' : formatInr(plan.groupTotalInr)}
                    </span>
                  </div>
                  <p className="font-label text-label-sm text-secondary-text tabular-nums">
                    {plan.perPersonInr === 0 ? 'Free Entry' : `${formatInr(plan.perPersonInr)} / person all-in`}
                  </p>

                  <div className="flex flex-wrap gap-xs pt-micro">
                    <Link
                      to={`/events/${plan.event.slug}`}
                      className="flex-1 min-h-[44px] px-sm rounded-md bg-vibrant-orange text-deep-navy font-label text-label-md inline-flex items-center justify-center hover:brightness-95"
                    >
                      Book Tickets
                    </Link>
                    <Link
                      to={`/groups?event=${plan.event._id}`}
                      className="min-h-[44px] px-sm rounded-md bg-deep-navy text-card-surface font-label text-label-sm inline-flex items-center"
                    >
                      Group Vote
                    </Link>
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `Weekend plan (${plan.label}): ${plan.event.title} on ${plan.event.dateDisplay} at ${plan.event.venueName}, ${plan.event.city} (~${formatInr(plan.perPersonInr)}/person) ${window.location.origin}/events/${plan.event.slug}`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Share plan on WhatsApp"
                      className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-success font-label text-label-sm inline-flex items-center"
                    >
                      WhatsApp
                    </a>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
