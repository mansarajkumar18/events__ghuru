export interface ParsedNaturalQuery {
  rawQuery: string;
  city?: string;
  category?: string;
  mood?: string;
  timeBucket?: 'TODAY' | 'TOMORROW' | 'THIS_WEEKEND' | 'THIS_MONTH';
  freeOnly?: boolean;
  priceMax?: number;
  priceMaxStrict?: boolean;
  cleanKeyword: string;
  hasStructuredIntent: boolean;
  chips: string[];
}

const CITY_PATTERNS: Array<{ canonical: string; regex: RegExp }> = [
  { canonical: 'Chennai', regex: /\b(?:in\s+)?chennai\b/i },
  { canonical: 'Bengaluru', regex: /\b(?:in\s+)?(?:bengaluru|bangalore|blr)\b/i },
  { canonical: 'Mumbai', regex: /\b(?:in\s+)?(?:mumbai|bombay|bandra)\b/i },
  { canonical: 'Delhi NCR', regex: /\b(?:in\s+)?(?:delhi\s*ncr|new\s*delhi|delhi|gurgaon|gurugram|noida)\b/i },
  { canonical: 'Hyderabad', regex: /\b(?:in\s+)?hyderabad\b/i },
  { canonical: 'Pune', regex: /\b(?:in\s+)?pune\b/i },
];

const CATEGORY_PATTERNS: Array<{ canonical: string; regex: RegExp }> = [
  { canonical: 'Concerts', regex: /\b(?:concerts?|music|gigs?|indie|techno|live\s+music)\b/i },
  { canonical: 'Comedy', regex: /\b(?:comedy|stand[-\s]?up|improv|comedian)\b/i },
  { canonical: 'Food Festivals', regex: /\b(?:food\s*festivals?|food\s*trucks?|food|culinary|tastings?|brunch)\b/i },
  { canonical: 'Sports', regex: /\b(?:sports?|cricket|ipl|screening|match|football|marathon)\b/i },
  { canonical: 'Workshops', regex: /\b(?:workshops?|pottery|painting|ceramic|craft|masterclass)\b/i },
  { canonical: 'Tech & Meetups', regex: /\b(?:tech\s*(?:&|and)?\s*meetups?|tech|summit|ai|dev|developer|startup|conference|meetup)\b/i },
  { canonical: 'Arts & Culture', regex: /\b(?:arts?\s*(?:&|and)?\s*culture|sufi|heritage|theatre|theater|art\s+show)\b/i },
];

const MOOD_PATTERNS: Array<{ canonical: string; regex: RegExp }> = [
  { canonical: 'Date Night', regex: /\bdate\s*night\b/i },
  { canonical: 'Family Friendly', regex: /\bfamily(?:\s*friendly)?\b/i },
];

const TIME_PATTERNS: Array<{ bucket: 'TODAY' | 'TOMORROW' | 'THIS_WEEKEND' | 'THIS_MONTH'; label: string; regex: RegExp }> = [
  { bucket: 'THIS_WEEKEND', label: 'This Weekend', regex: /\b(?:this\s+)?weekend\b/i },
  { bucket: 'TOMORROW', label: 'Tomorrow', regex: /\btomorrow\b/i },
  { bucket: 'TODAY', label: 'Tonight / Today', regex: /\b(?:tonight|today)\b/i },
  { bucket: 'THIS_MONTH', label: 'This Month', regex: /\bthis\s+month\b/i },
];

/**
 * Parses natural-language event discovery queries (e.g. "comedy tonight under 500",
 * "free tech meetup in hyderabad", "anirudh live chennai") into structured filter tokens
 * while preserving unmatched keywords so search always falls back cleanly to keyword/fuzzy matching.
 */
export function parseNaturalSearchQuery(rawInput: string): ParsedNaturalQuery {
  const rawQuery = rawInput.trim();
  if (!rawQuery) {
    return { rawQuery: '', cleanKeyword: '', hasStructuredIntent: false, chips: [] };
  }

  let working = rawQuery;
  let city: string | undefined;
  let category: string | undefined;
  let mood: string | undefined;
  let timeBucket: ParsedNaturalQuery['timeBucket'];
  let freeOnly: boolean | undefined;
  let priceMax: number | undefined;
  let priceMaxStrict: boolean | undefined;
  const chips: string[] = [];

  for (const item of CITY_PATTERNS) {
    if (item.regex.test(working)) {
      city = item.canonical;
      working = working.replace(item.regex, ' ');
      chips.push(item.canonical);
      break;
    }
  }

  for (const item of TIME_PATTERNS) {
    if (item.regex.test(working)) {
      timeBucket = item.bucket;
      working = working.replace(item.regex, ' ');
      chips.push(item.label);
      break;
    }
  }

  const priceMatch = working.match(/\b(?:under|below|less\s+than|max|upto|up\s+to)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})\b/i);
  if (priceMatch) {
    const num = Number(priceMatch[1]);
    if (Number.isFinite(num) && num >= 0) {
      if (num === 0) {
        freeOnly = true;
        chips.push('Free Entry');
      } else {
        priceMax = num;
        priceMaxStrict = /\b(?:under|below|less\s+than)\b/i.test(priceMatch[0]);
        chips.push(`Under ₹${num.toLocaleString('en-IN')}`);
      }
      working = working.replace(priceMatch[0], ' ');
    }
  }

  if (!freeOnly && /\bfree(?:\s+events?|\s+entry|\s+passes?)?\b/i.test(working)) {
    freeOnly = true;
    working = working.replace(/\bfree(?:\s+events?|\s+entry|\s+passes?)?\b/i, ' ');
    chips.push('Free');
  }

  for (const item of MOOD_PATTERNS) {
    if (item.regex.test(working)) {
      mood = item.canonical;
      working = working.replace(item.regex, ' ');
      chips.push(item.canonical);
      break;
    }
  }

  for (const item of CATEGORY_PATTERNS) {
    if (item.regex.test(working)) {
      category = item.canonical;
      working = working.replace(item.regex, ' ');
      chips.push(item.canonical);
      break;
    }
  }

  // Strip lingering prepositions/articles left over after removing structured tokens
  const cleanKeyword = working
    .replace(/\b(?:events?|shows?|tickets?|passes?|in|at|on|for|near|with|me|the|and|or)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const hasStructuredIntent = Boolean(city || category || mood || timeBucket || freeOnly || priceMax);

  return {
    rawQuery,
    city,
    category,
    mood,
    timeBucket,
    freeOnly,
    priceMax,
    priceMaxStrict,
    cleanKeyword: hasStructuredIntent && cleanKeyword.length < 2 ? '' : cleanKeyword,
    hasStructuredIntent,
    chips,
  };
}
