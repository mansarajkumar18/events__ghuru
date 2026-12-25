import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EventDoc } from '../../types';
import { CITIES } from '../../context/CityContext';

const MOOD_OPTIONS = [
  { label: 'Any Vibe', category: 'All', mood: '' },
  { label: 'Concerts & Music', category: 'Concerts', mood: '' },
  { label: 'Stand-up Comedy', category: 'Comedy', mood: '' },
  { label: 'Date Night', category: 'All', mood: 'Date Night' },
  { label: 'Family Friendly', category: 'All', mood: 'Family Friendly' },
  { label: 'Food & Tastings', category: 'Food Festivals', mood: '' },
  { label: 'Workshops & Crafts', category: 'Workshops', mood: '' },
];

const BUDGET_OPTIONS = [
  { value: 'any', label: 'Any Budget' },
  { value: 'free', label: 'Free Entry' },
  { value: '499', label: 'Under ₹499' },
  { value: '1000', label: 'Under ₹1,000' },
];

const WHEN_OPTIONS = [
  { value: 'THIS_WEEKEND', label: 'This Weekend' },
  { value: 'TODAY', label: 'Tonight / Today' },
  { value: 'TOMORROW', label: 'Tomorrow' },
  { value: '', label: 'Any Upcoming Date' },
];

/**
 * Interactive Weekend Outing Quick Finder backed by live catalogue filtering cleanly
 * bridging users straight into filtered discovery without fabricating planned itineraries.
 */
export function WeekendQuickFinderStrip({
  city,
  allEvents,
}: {
  city: string;
  allEvents: EventDoc[];
}) {
  const navigate = useNavigate();
  const [pickedCity, setPickedCity] = useState(city);
  const [moodIdx, setMoodIdx] = useState(0);
  const [budget, setBudget] = useState('any');
  const [when, setWhen] = useState('THIS_WEEKEND');

  useEffect(() => {
    setPickedCity(city);
  }, [city]);

  const selectedMood = MOOD_OPTIONS[moodIdx] || MOOD_OPTIONS[0];

  const matchCount = useMemo(() => {
    return allEvents.filter((ev) => {
      if (pickedCity && pickedCity !== 'All' && ev.city !== pickedCity) return false;
      if (selectedMood.category !== 'All' && ev.category !== selectedMood.category) return false;
      if (selectedMood.mood && !ev.moodTags.includes(selectedMood.mood)) return false;
      if (budget === 'free' && ev.minPriceInr > 0) return false;
      if (budget === '499' && ev.minPriceInr >= 499) return false;
      if (budget === '1000' && ev.minPriceInr > 1000) return false;
      return true;
    }).length;
  }, [allEvents, pickedCity, selectedMood, budget]);

  const handleGo = () => {
    const qs = new URLSearchParams();
    qs.set('city', pickedCity || 'All');
    if (selectedMood.category !== 'All') qs.set('category', selectedMood.category);
    if (selectedMood.mood) qs.set('mood', selectedMood.mood);
    if (budget === 'free') {
      qs.set('freeOnly', 'true');
    } else if (budget === '499') {
      qs.set('priceMax', '499');
      qs.set('priceMaxStrict', 'true');
    } else if (budget === '1000') {
      qs.set('priceMax', '1000');
    }
    if (when) qs.set('timeBucket', when);
    navigate(`/explore?${qs.toString()}`);
  };

  return (
    <section className="bg-card-surface border border-border-line rounded-lg p-md md:p-lg shadow-sm flex flex-col gap-md">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <span className="inline-flex items-center gap-micro px-xs py-micro rounded-full bg-purple-light text-purple-deep font-label text-label-sm uppercase">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              event_note
            </span>
            Weekend Outing Finder
          </span>
          <h2 className="font-headline text-headline-md text-main-text mt-xs">
            Tell us your city, mood &amp; budget
          </h2>
        </div>
        <span className="font-label text-label-md text-secondary-text tabular-nums">
          {matchCount} live show{matchCount === 1 ? '' : 's'}{' '}
          {matchCount === 1 ? 'matches' : 'match'} your city &amp; budget filters
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-sm items-end">
        <label className="flex flex-col gap-micro">
          <span className="font-label text-label-sm uppercase text-secondary-text">City</span>
          <select
            aria-label="Finder city"
            value={pickedCity}
            onChange={(e) => setPickedCity(e.target.value)}
            className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md text-main-text focus:outline-none focus:border-electric-purple"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Cities' : c}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-micro">
          <span className="font-label text-label-sm uppercase text-secondary-text">Mood / Vibe</span>
          <select
            aria-label="Finder vibe"
            value={moodIdx}
            onChange={(e) => setMoodIdx(Number(e.target.value))}
            className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md text-main-text focus:outline-none focus:border-electric-purple"
          >
            {MOOD_OPTIONS.map((opt, idx) => (
              <option key={opt.label} value={idx}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-micro">
          <span className="font-label text-label-sm uppercase text-secondary-text">Budget</span>
          <select
            aria-label="Finder budget"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md text-main-text focus:outline-none focus:border-electric-purple"
          >
            {BUDGET_OPTIONS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-micro">
          <span className="font-label text-label-sm uppercase text-secondary-text">When</span>
          <select
            aria-label="Finder date window"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md text-main-text focus:outline-none focus:border-electric-purple"
          >
            {WHEN_OPTIONS.map((w) => (
              <option key={w.label} value={w.value}>
                {w.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={handleGo}
          className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-lg inline-flex items-center justify-center gap-xs hover:bg-navy-surface transition"
        >
          <span>See Matching Events</span>
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            arrow_forward
          </span>
        </button>
      </div>
    </section>
  );
}
