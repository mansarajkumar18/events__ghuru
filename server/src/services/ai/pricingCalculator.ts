// Deterministic ticket revenue, fee, GST, TDS, and break-even calculator
// Pure TypeScript math — NEVER delegated to an LLM.

export interface PricingTierInput {
  name: string;
  priceInr: number;
  capacity: number;
}

export interface FeeRates {
  commissionPercent: number;
  gstOnCommissionPercent: number;
  tdsPercent: number;
}

export const DEFAULT_FEE_RATES: FeeRates = {
  commissionPercent: 8,
  gstOnCommissionPercent: 18,
  tdsPercent: 1,
};

export interface ScenarioRow {
  label?: string;
  bookingPct: number;
  ticketsSold: number;
  grossRevenueInr: number;
  estimatedCommissionInr: number;
  gstOnCommissionInr: number;
  tdsInr: number;
  estimatedNetPayoutInr: number;
  estimatedNetAfterCostsInr: number | null;
  categoryBreakdown: Array<{ name: string; ticketsSold: number; revenueInr: number }>;
}

export interface ScenarioCalculationResult {
  totalCapacity: number;
  weightedAvgTicketPriceInr: number;
  maxGrossRevenueInr: number;
  totalCostInr: number | null;
  breakEvenTickets: number | null;
  feeRates: FeeRates;
  scenarios: ScenarioRow[];
  disclaimer: string;
}

export function validateTierInputs(
  rawTiers: unknown
): { valid: true; tiers: PricingTierInput[] } | { valid: false; error: string } {
  if (!Array.isArray(rawTiers) || rawTiers.length === 0) {
    return { valid: false, error: 'At least one ticket tier is required.' };
  }
  if (rawTiers.length > 12) {
    return { valid: false, error: 'Maximum 12 ticket tiers are allowed.' };
  }
  const tiers: PricingTierInput[] = [];
  for (let i = 0; i < rawTiers.length; i++) {
    const item = rawTiers[i];
    if (!item || typeof item !== 'object') {
      return { valid: false, error: `Invalid ticket tier at row ${i + 1}.` };
    }
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim().slice(0, 60) : `Tier ${i + 1}`;
    const priceInr = Number(rec.priceInr);
    const capacity = Number(rec.capacity);

    if (!Number.isFinite(priceInr) || priceInr < 0 || priceInr > 1_000_000) {
      return { valid: false, error: `Price for "${name}" must be between ₹0 and ₹10,00,000.` };
    }
    if (!Number.isFinite(capacity) || !Number.isInteger(capacity) || capacity <= 0 || capacity > 1_000_000) {
      return { valid: false, error: `Capacity for "${name}" must be a positive whole number.` };
    }
    tiers.push({ name, priceInr: Math.round(priceInr), capacity });
  }
  return { valid: true, tiers };
}

export function validateBookingPercentages(
  rawPcts: unknown
): { valid: true; pcts: number[] } | { valid: false; error: string } {
  if (rawPcts === undefined || rawPcts === null) {
    return { valid: true, pcts: [30, 50, 75, 100] };
  }
  if (!Array.isArray(rawPcts) || rawPcts.length === 0 || rawPcts.length > 6) {
    return { valid: false, error: 'Provide between 1 and 6 booking percentage scenarios.' };
  }
  const pcts: number[] = [];
  for (const val of rawPcts) {
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      return { valid: false, error: 'Booking percentages must be numbers between 0 and 100.' };
    }
    pcts.push(Math.round(num));
  }
  return { valid: true, pcts: Array.from(new Set(pcts)).sort((a, b) => a - b) };
}

export function calculateRevenueScenarios(params: {
  tiers: PricingTierInput[];
  bookingPcts?: number[];
  scenarioLabels?: string[];
  totalCostInr?: number | null;
  feeRates?: Partial<FeeRates>;
}): ScenarioCalculationResult {
  const feeRates: FeeRates = {
    commissionPercent:
      typeof params.feeRates?.commissionPercent === 'number' && params.feeRates.commissionPercent >= 0
        ? params.feeRates.commissionPercent
        : DEFAULT_FEE_RATES.commissionPercent,
    gstOnCommissionPercent:
      typeof params.feeRates?.gstOnCommissionPercent === 'number' && params.feeRates.gstOnCommissionPercent >= 0
        ? params.feeRates.gstOnCommissionPercent
        : DEFAULT_FEE_RATES.gstOnCommissionPercent,
    tdsPercent:
      typeof params.feeRates?.tdsPercent === 'number' && params.feeRates.tdsPercent >= 0
        ? params.feeRates.tdsPercent
        : DEFAULT_FEE_RATES.tdsPercent,
  };

  const totalCapacity = params.tiers.reduce((sum, t) => sum + t.capacity, 0);
  const maxGrossRevenueInr = params.tiers.reduce((sum, t) => sum + t.priceInr * t.capacity, 0);
  const weightedAvgTicketPriceInr = totalCapacity > 0 ? Math.round(maxGrossRevenueInr / totalCapacity) : 0;

  const pcts = params.bookingPcts && params.bookingPcts.length > 0 ? params.bookingPcts : [30, 50, 75, 100];
  const hasCost =
    typeof params.totalCostInr === 'number' && Number.isFinite(params.totalCostInr) && params.totalCostInr >= 0;
  const totalCostInr = hasCost ? Math.round(params.totalCostInr!) : null;

  const scenarios: ScenarioRow[] = pcts.map((bookingPct, idx) => {
    const ratio = bookingPct / 100;
    const categoryBreakdown = params.tiers.map((t) => {
      const sold = Math.round(t.capacity * ratio);
      return { name: t.name, ticketsSold: sold, revenueInr: sold * t.priceInr };
    });
    const ticketsSold = categoryBreakdown.reduce((sum, c) => sum + c.ticketsSold, 0);
    const grossRevenueInr = categoryBreakdown.reduce((sum, c) => sum + c.revenueInr, 0);
    const estimatedCommissionInr = Math.round((grossRevenueInr * feeRates.commissionPercent) / 100);
    const gstOnCommissionInr = Math.round(
      (estimatedCommissionInr * feeRates.gstOnCommissionPercent) / 100
    );
    const tdsInr = Math.round((grossRevenueInr * feeRates.tdsPercent) / 100);
    const estimatedNetPayoutInr = Math.max(
      0,
      grossRevenueInr - estimatedCommissionInr - gstOnCommissionInr - tdsInr
    );
    const estimatedNetAfterCostsInr =
      totalCostInr !== null ? estimatedNetPayoutInr - totalCostInr : null;

    const defaultLabel =
      pcts.length === 3
        ? idx === 0
          ? 'Conservative'
          : idx === 1
            ? 'Expected'
            : 'Optimistic'
        : `${bookingPct}% Scenario`;

    return {
      label: params.scenarioLabels?.[idx] || defaultLabel,
      bookingPct,
      ticketsSold,
      grossRevenueInr,
      estimatedCommissionInr,
      gstOnCommissionInr,
      tdsInr,
      estimatedNetPayoutInr,
      estimatedNetAfterCostsInr,
      categoryBreakdown,
    };
  });

  // Net revenue retained per weighted-average ticket after commission, GST on commission, and TDS
  const netPct =
    1 -
    (feeRates.commissionPercent / 100) * (1 + feeRates.gstOnCommissionPercent / 100) -
    feeRates.tdsPercent / 100;
  const netPerTicket = weightedAvgTicketPriceInr * Math.max(0.01, netPct);
  const breakEvenTickets =
    totalCostInr !== null && totalCostInr > 0 && netPerTicket > 0
      ? Math.ceil(totalCostInr / netPerTicket)
      : totalCostInr === 0
        ? 0
        : null;

  return {
    totalCapacity,
    weightedAvgTicketPriceInr,
    maxGrossRevenueInr,
    totalCostInr,
    breakEvenTickets,
    feeRates,
    scenarios,
    disclaimer:
      'Scenario estimates only — calculated deterministically from your inputs and platform fee assumptions. Not guaranteed ticket sales, income, or profit.',
  };
}

export interface CategoryConfigInput {
  name: string;
  capacity: number;
  currentPriceInr: number;
  minPriceInr?: number | null;
  maxPriceInr?: number | null;
  saleStartDate?: string | null;
  saleEndDate?: string | null;
  benefits?: string;
}

export function validateCategoryConfigs(
  rawCategories: unknown,
  eventTotalCapacity?: number | null
): { valid: true; categories: CategoryConfigInput[]; totalQuantity: number } | { valid: false; error: string } {
  if (!Array.isArray(rawCategories) || rawCategories.length === 0) {
    return { valid: false, error: 'At least one ticket category is required.' };
  }
  if (rawCategories.length > 12) {
    return { valid: false, error: 'Maximum 12 ticket categories allowed.' };
  }
  const categories: CategoryConfigInput[] = [];
  let totalQuantity = 0;

  for (let i = 0; i < rawCategories.length; i++) {
    const item = rawCategories[i];
    if (!item || typeof item !== 'object') {
      return { valid: false, error: `Invalid category at row ${i + 1}.` };
    }
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim().slice(0, 60) : '';
    if (!name) return { valid: false, error: `Category name is required at row ${i + 1}.` };

    const capacity = Number(rec.capacity);
    if (!Number.isFinite(capacity) || !Number.isInteger(capacity) || capacity <= 0 || capacity > 1_000_000) {
      return { valid: false, error: `Quantity for "${name}" must be a positive whole number.` };
    }
    const currentPriceInr = Number(rec.currentPriceInr ?? rec.priceInr ?? 0);
    if (!Number.isFinite(currentPriceInr) || currentPriceInr < 0 || currentPriceInr > 1_000_000) {
      return { valid: false, error: `Current price for "${name}" cannot be negative.` };
    }

    const minPriceInr =
      rec.minPriceInr !== undefined && rec.minPriceInr !== null && rec.minPriceInr !== ''
        ? Number(rec.minPriceInr)
        : null;
    const maxPriceInr =
      rec.maxPriceInr !== undefined && rec.maxPriceInr !== null && rec.maxPriceInr !== ''
        ? Number(rec.maxPriceInr)
        : null;

    if (minPriceInr !== null && (!Number.isFinite(minPriceInr) || minPriceInr < 0)) {
      return { valid: false, error: `Minimum acceptable price for "${name}" cannot be negative.` };
    }
    if (maxPriceInr !== null && (!Number.isFinite(maxPriceInr) || maxPriceInr < 0)) {
      return { valid: false, error: `Maximum acceptable price for "${name}" cannot be negative.` };
    }
    if (minPriceInr !== null && maxPriceInr !== null && minPriceInr > maxPriceInr) {
      return { valid: false, error: `Minimum price cannot exceed maximum price for "${name}".` };
    }

    const saleStartDate = typeof rec.saleStartDate === 'string' && rec.saleStartDate.trim() ? rec.saleStartDate.trim() : null;
    const saleEndDate = typeof rec.saleEndDate === 'string' && rec.saleEndDate.trim() ? rec.saleEndDate.trim() : null;
    if (saleStartDate && saleEndDate) {
      const startMs = Date.parse(saleStartDate);
      const endMs = Date.parse(saleEndDate);
      if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
        return { valid: false, error: `Invalid sale date format for "${name}".` };
      }
      if (endMs < startMs) {
        return { valid: false, error: `Sale end date cannot precede sale start date for "${name}".` };
      }
    }

    totalQuantity += capacity;
    categories.push({
      name,
      capacity,
      currentPriceInr: Math.round(currentPriceInr),
      minPriceInr: minPriceInr !== null ? Math.round(minPriceInr) : null,
      maxPriceInr: maxPriceInr !== null ? Math.round(maxPriceInr) : null,
      saleStartDate,
      saleEndDate,
      benefits: typeof rec.benefits === 'string' ? rec.benefits.trim().slice(0, 240) : '',
    });
  }

  if (
    typeof eventTotalCapacity === 'number' &&
    Number.isFinite(eventTotalCapacity) &&
    eventTotalCapacity > 0 &&
    totalQuantity > eventTotalCapacity
  ) {
    return {
      valid: false,
      error: `Total category quantity (${totalQuantity}) exceeds event capacity (${eventTotalCapacity}).`,
    };
  }

  return { valid: true, categories, totalQuantity };
}

export function calculateGroupDiscountPrice(params: {
  unitPriceInr: number;
  groupSize: number;
  discountPercent: number;
}): { valid: true; groupTotalInr: number; effectiveUnitPriceInr: number; savingsInr: number } | { valid: false; error: string } {
  const unit = Number(params.unitPriceInr);
  const size = Number(params.groupSize);
  const disc = Number(params.discountPercent);
  if (!Number.isFinite(unit) || unit < 0) return { valid: false, error: 'Unit price cannot be negative.' };
  if (!Number.isFinite(size) || !Number.isInteger(size) || size < 2 || size > 50) {
    return { valid: false, error: 'Group size must be a whole number between 2 and 50.' };
  }
  if (!Number.isFinite(disc) || disc < 0 || disc > 60) {
    return { valid: false, error: 'Group discount must be between 0% and 60%.' };
  }
  const baseTotal = Math.round(unit * size);
  const savingsInr = Math.round((baseTotal * disc) / 100);
  const groupTotalInr = Math.max(0, baseTotal - savingsInr);
  const effectiveUnitPriceInr = Math.round(groupTotalInr / size);
  return { valid: true, groupTotalInr, effectiveUnitPriceInr, savingsInr };
}

export interface CategoryPerformanceRow {
  name: string;
  priceInr: number;
  capacity: number;
  sold: number;
  remaining: number;
  bookingPct: number;
  revenueInr: number;
}

export function analyzeCategoryPerformance(
  tiers: Array<{ name: string; priceInr: number; capacity: number; sold?: number }>
): {
  hasSalesData: boolean;
  totalCapacity: number;
  totalSold: number;
  totalRemaining: number;
  totalRecordedRevenueInr: number;
  rows: CategoryPerformanceRow[];
  bestPerforming: string | null;
  slowMoving: string | null;
} {
  const rows: CategoryPerformanceRow[] = tiers.map((t) => {
    const cap = Math.max(0, Math.round(Number(t.capacity) || 0));
    const sold = Math.max(0, Math.min(cap, Math.round(Number(t.sold) || 0)));
    const price = Math.max(0, Math.round(Number(t.priceInr) || 0));
    return {
      name: t.name || 'Tier',
      priceInr: price,
      capacity: cap,
      sold,
      remaining: Math.max(0, cap - sold),
      bookingPct: cap > 0 ? Math.round((sold / cap) * 100) : 0,
      revenueInr: sold * price,
    };
  });
  const totalCapacity = rows.reduce((s, r) => s + r.capacity, 0);
  const totalSold = rows.reduce((s, r) => s + r.sold, 0);
  const totalRemaining = rows.reduce((s, r) => s + r.remaining, 0);
  const totalRecordedRevenueInr = rows.reduce((s, r) => s + r.revenueInr, 0);
  const hasSalesData = totalSold > 0;
  let bestPerforming: string | null = null;
  let slowMoving: string | null = null;
  if (hasSalesData && rows.length > 0) {
    const byPct = [...rows].sort((a, b) => b.bookingPct - a.bookingPct || b.revenueInr - a.revenueInr);
    bestPerforming = byPct[0].name;
    slowMoving = byPct.length > 1 ? byPct[byPct.length - 1].name : null;
  }
  return {
    hasSalesData,
    totalCapacity,
    totalSold,
    totalRemaining,
    totalRecordedRevenueInr,
    rows,
    bestPerforming,
    slowMoving,
  };
}
