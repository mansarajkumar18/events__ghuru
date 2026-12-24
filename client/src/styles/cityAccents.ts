export interface CityAccentStyle {
  name: string;
  accentCssVar: string;
  tintCssVar: string;
  icon: string;
  tagline: string;
}

export const CITY_ACCENTS: Record<string, CityAccentStyle> = {
  Chennai: {
    name: 'Chennai',
    accentCssVar: 'var(--eg-city-chennai)',
    tintCssVar: 'var(--eg-city-chennai-tint)',
    icon: 'beach_access',
    tagline: 'Marina concerts, Carnatic-comedy & ECR nights',
  },
  Bengaluru: {
    name: 'Bengaluru',
    accentCssVar: 'var(--eg-city-bengaluru)',
    tintCssVar: 'var(--eg-city-bengaluru-tint)',
    icon: 'park',
    tagline: 'Indiranagar gigs, craft workshops & tech meetups',
  },
  Mumbai: {
    name: 'Mumbai',
    accentCssVar: 'var(--eg-city-mumbai)',
    tintCssVar: 'var(--eg-city-mumbai-tint)',
    icon: 'local_activity',
    tagline: 'Bandra indie rooms, theatre & seafront festivals',
  },
  'Delhi NCR': {
    name: 'Delhi NCR',
    accentCssVar: 'var(--eg-city-delhi)',
    tintCssVar: 'var(--eg-city-delhi-tint)',
    icon: 'account_balance',
    tagline: 'Sufi heritage evenings, arenas & culinary pop-ups',
  },
  Hyderabad: {
    name: 'Hyderabad',
    accentCssVar: 'var(--eg-city-hyderabad)',
    tintCssVar: 'var(--eg-city-hyderabad-tint)',
    icon: 'terminal',
    tagline: 'AI summits, stadium shows & Deccan food trails',
  },
  Pune: {
    name: 'Pune',
    accentCssVar: 'var(--eg-city-pune)',
    tintCssVar: 'var(--eg-city-pune-tint)',
    icon: 'music_note',
    tagline: 'Acoustic courtyards & weekend studio sets',
  },
  All: {
    name: 'All Cities',
    accentCssVar: 'var(--eg-purple)',
    tintCssVar: 'var(--eg-purple-light)',
    icon: 'public',
    tagline: 'Live events curated across Indian cities',
  },
};

export function getCityAccent(city: string): CityAccentStyle {
  return CITY_ACCENTS[city] || CITY_ACCENTS.All;
}
