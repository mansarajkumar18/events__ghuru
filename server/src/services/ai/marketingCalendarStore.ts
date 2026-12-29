// AI 6 – Phase 3: Campaign Calendar Store & View Builder
// Zero-migration, strict organizer isolation, duplicate prevention, IST date validation.
// Note: Stored in-memory to avoid unmigrated DB tables on Neon. Optional Prisma persistence
// (MarketingCampaign / CampaignActivity) can be added later when a DB migration is approved.

import crypto from 'node:crypto';

export type CampaignStage = 'PRE_EVENT' | 'MID_CAMPAIGN' | 'FINAL_COUNTDOWN' | 'POST_EVENT';
export type ActivityStatus = 'PENDING' | 'COMPLETED';

export interface CampaignActivity {
  id: string;
  stage: CampaignStage;
  scheduledDate: string; // YYYY-MM-DD (IST)
  dayLabel: string;
  channel: string;
  activityType: string;
  topic: string;
  description: string;
  objective: string;
  ai2SuggestedAction: string;
  status: ActivityStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignRecord {
  id: string;
  organizerId: string;
  eventId: string | null;
  title: string;
  cadenceSummary: string;
  startDate: string | null;
  endDate: string | null;
  eventDate: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'COMPLETED';
  activities: CampaignActivity[];
  createdAt: string;
  updatedAt: string;
}

export const VALID_STAGES = new Set<CampaignStage>([
  'PRE_EVENT',
  'MID_CAMPAIGN',
  'FINAL_COUNTDOWN',
  'POST_EVENT',
]);

export const VALID_CHANNELS = new Set([
  'WhatsApp',
  'Instagram',
  'Facebook',
  'Email',
  'Offline',
  'LinkedIn',
  'X',
  'PR',
]);

const campaignStore = new Map<string, CampaignRecord>();

export function isValidIsoDate(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return false;
  const parsed = Date.parse(`${val.trim()}T00:00:00+05:30`);
  return !Number.isNaN(parsed);
}

export function normalizeStage(raw: unknown): CampaignStage {
  const s = String(raw || '').trim().toUpperCase() as CampaignStage;
  if (VALID_STAGES.has(s)) return s;
  return 'PRE_EVENT';
}

export function validateActivityDateBounds(
  scheduledDate: string,
  eventDate?: string | null
): { valid: true } | { valid: false; error: string } {
  if (!isValidIsoDate(scheduledDate)) {
    return { valid: false, error: `Invalid date "${scheduledDate}". Use YYYY-MM-DD format.` };
  }
  if (eventDate && isValidIsoDate(eventDate)) {
    const actMs = Date.parse(`${scheduledDate}T00:00:00+05:30`);
    const evMs = Date.parse(`${eventDate}T00:00:00+05:30`);
    const maxPostEventMs = evMs + 7 * 86_400_000;
    const minPreEventMs = evMs - 180 * 86_400_000;
    if (actMs > maxPostEventMs) {
      return {
        valid: false,
        error: `Scheduled date ${scheduledDate} cannot be more than 7 days after event date (${eventDate}).`,
      };
    }
    if (actMs < minPreEventMs) {
      return {
        valid: false,
        error: `Scheduled date ${scheduledDate} is too far before event date (${eventDate}).`,
      };
    }
  }
  return { valid: true };
}

function makeActivityKey(a: { scheduledDate: string; channel: string; topic: string }): string {
  return `${a.scheduledDate}|${a.channel.trim().toLowerCase()}|${a.topic.trim().toLowerCase()}`;
}

export function deduplicateActivities(items: CampaignActivity[]): {
  unique: CampaignActivity[];
  duplicatesRemoved: number;
} {
  const seen = new Set<string>();
  const unique: CampaignActivity[] = [];
  let duplicatesRemoved = 0;
  for (const item of items) {
    const k = makeActivityKey(item);
    if (seen.has(k)) {
      duplicatesRemoved += 1;
      continue;
    }
    seen.add(k);
    unique.push(item);
  }
  return { unique, duplicatesRemoved };
}

export function createCampaign(params: {
  organizerId: string;
  eventId?: string | null;
  title: string;
  cadenceSummary?: string;
  eventDate?: string | null;
  activities: Array<{
    stage?: string;
    scheduledDate: string;
    dayLabel?: string;
    channel: string;
    activityType?: string;
    topic: string;
    description?: string;
    objective?: string;
    ai2SuggestedAction?: string;
  }>;
}): { ok: true; campaign: CampaignRecord; duplicatesRemoved: number } | { ok: false; statusCode: number; error: string } {
  const title = String(params.title || '').trim().slice(0, 140);
  if (title.length < 3) {
    return { ok: false, statusCode: 400, error: 'Campaign title must be at least 3 characters.' };
  }
  if (!Array.isArray(params.activities) || params.activities.length === 0) {
    return { ok: false, statusCode: 400, error: 'At least one campaign activity is required.' };
  }
  if (params.activities.length > 40) {
    return { ok: false, statusCode: 400, error: 'Maximum 40 activities allowed per campaign.' };
  }

  const eventDate = params.eventDate && isValidIsoDate(params.eventDate) ? params.eventDate.trim() : null;
  const nowIso = new Date().toISOString();
  const built: CampaignActivity[] = [];

  for (let i = 0; i < params.activities.length; i++) {
    const raw = params.activities[i];
    const topic = String(raw.topic || '').trim().slice(0, 160);
    if (!topic) {
      return { ok: false, statusCode: 400, error: `Activity ${i + 1} is missing a topic.` };
    }
    const dateCheck = validateActivityDateBounds(raw.scheduledDate, eventDate);
    if (!dateCheck.valid) {
      return { ok: false, statusCode: 400, error: dateCheck.error };
    }
    built.push({
      id: `act_${crypto.randomBytes(4).toString('hex')}`,
      stage: normalizeStage(raw.stage),
      scheduledDate: raw.scheduledDate.trim(),
      dayLabel: String(raw.dayLabel || raw.scheduledDate).trim().slice(0, 60),
      channel: String(raw.channel || 'Instagram').trim().slice(0, 40),
      activityType: String(raw.activityType || 'Announcement').trim().slice(0, 40),
      topic,
      description: String(raw.description || '').trim().slice(0, 400),
      objective: String(raw.objective || '').trim().slice(0, 200),
      ai2SuggestedAction: String(raw.ai2SuggestedAction || 'SOCIAL_CAPTION').trim().slice(0, 40),
      status: 'PENDING',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const { unique, duplicatesRemoved } = deduplicateActivities(built);
  unique.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

  const record: CampaignRecord = {
    id: `cmp_${crypto.randomBytes(5).toString('hex')}`,
    organizerId: params.organizerId,
    eventId: params.eventId?.trim() || null,
    title,
    cadenceSummary: String(params.cadenceSummary || '').trim().slice(0, 300),
    startDate: unique[0]?.scheduledDate ?? null,
    endDate: unique[unique.length - 1]?.scheduledDate ?? null,
    eventDate,
    status: 'ACTIVE',
    activities: unique,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  campaignStore.set(record.id, record);
  return { ok: true, campaign: record, duplicatesRemoved };
}

export function listCampaignsForOrganizer(organizerId: string, role: string, eventId?: string): CampaignRecord[] {
  const results: CampaignRecord[] = [];
  for (const c of campaignStore.values()) {
    if (role !== 'ADMIN' && c.organizerId !== organizerId) continue;
    if (eventId && c.eventId !== eventId) continue;
    results.push(c);
  }
  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getCampaignAuthorized(
  campaignId: string,
  organizerId: string,
  role: string
): { ok: true; campaign: CampaignRecord } | { ok: false; statusCode: number; error: string } {
  const found = campaignStore.get(campaignId);
  if (!found) return { ok: false, statusCode: 404, error: 'Campaign not found.' };
  if (role !== 'ADMIN' && found.organizerId !== organizerId) {
    return { ok: false, statusCode: 403, error: 'Forbidden: cannot access another organizer\'s campaign.' };
  }
  return { ok: true, campaign: found };
}

export function updateCampaignMeta(params: {
  campaignId: string;
  organizerId: string;
  role: string;
  title?: string;
  status?: string;
}): { ok: true; campaign: CampaignRecord } | { ok: false; statusCode: number; error: string } {
  const auth = getCampaignAuthorized(params.campaignId, params.organizerId, params.role);
  if (!auth.ok) return auth;
  const c = auth.campaign;
  if (params.title !== undefined) {
    const clean = String(params.title).trim().slice(0, 140);
    if (clean.length < 3) return { ok: false, statusCode: 400, error: 'Title must be at least 3 characters.' };
    c.title = clean;
  }
  if (params.status !== undefined) {
    const st = String(params.status).toUpperCase();
    if (st === 'DRAFT' || st === 'ACTIVE' || st === 'COMPLETED') {
      c.status = st;
    } else {
      return { ok: false, statusCode: 400, error: 'Invalid status. Use DRAFT, ACTIVE, or COMPLETED.' };
    }
  }
  c.updatedAt = new Date().toISOString();
  return { ok: true, campaign: c };
}

export function deleteCampaign(campaignId: string, organizerId: string, role: string) {
  const auth = getCampaignAuthorized(campaignId, organizerId, role);
  if (!auth.ok) return auth;
  campaignStore.delete(campaignId);
  return { ok: true as const, deletedId: campaignId };
}

export function addActivityToCampaign(params: {
  campaignId: string;
  organizerId: string;
  role: string;
  activity: {
    stage?: string;
    scheduledDate: string;
    dayLabel?: string;
    channel: string;
    activityType?: string;
    topic: string;
    description?: string;
    objective?: string;
    ai2SuggestedAction?: string;
  };
}): { ok: true; activity: CampaignActivity; campaign: CampaignRecord } | { ok: false; statusCode: number; error: string } {
  const auth = getCampaignAuthorized(params.campaignId, params.organizerId, params.role);
  if (!auth.ok) return auth;
  const c = auth.campaign;

  const topic = String(params.activity.topic || '').trim().slice(0, 160);
  if (!topic) return { ok: false, statusCode: 400, error: 'Activity topic is required.' };
  const dateCheck = validateActivityDateBounds(params.activity.scheduledDate, c.eventDate);
  if (!dateCheck.valid) return { ok: false, statusCode: 400, error: dateCheck.error };

  const channel = String(params.activity.channel || 'Instagram').trim().slice(0, 40);
  const dupKey = makeActivityKey({ scheduledDate: params.activity.scheduledDate.trim(), channel, topic });
  if (c.activities.some((a) => makeActivityKey(a) === dupKey)) {
    return { ok: false, statusCode: 409, error: 'Duplicate activity for the same date, channel, and topic.' };
  }

  const nowIso = new Date().toISOString();
  const act: CampaignActivity = {
    id: `act_${crypto.randomBytes(4).toString('hex')}`,
    stage: normalizeStage(params.activity.stage),
    scheduledDate: params.activity.scheduledDate.trim(),
    dayLabel: String(params.activity.dayLabel || params.activity.scheduledDate).trim().slice(0, 60),
    channel,
    activityType: String(params.activity.activityType || 'Highlight').trim().slice(0, 40),
    topic,
    description: String(params.activity.description || '').trim().slice(0, 400),
    objective: String(params.activity.objective || '').trim().slice(0, 200),
    ai2SuggestedAction: String(params.activity.ai2SuggestedAction || 'SOCIAL_CAPTION').trim().slice(0, 40),
    status: 'PENDING',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  c.activities.push(act);
  c.activities.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  c.startDate = c.activities[0]?.scheduledDate ?? null;
  c.endDate = c.activities[c.activities.length - 1]?.scheduledDate ?? null;
  c.updatedAt = nowIso;
  return { ok: true, activity: act, campaign: c };
}

export function updateActivityInCampaign(params: {
  campaignId: string;
  activityId: string;
  organizerId: string;
  role: string;
  patch: Partial<{
    stage: string;
    scheduledDate: string;
    channel: string;
    topic: string;
    description: string;
    objective: string;
    status: string;
  }>;
}): { ok: true; activity: CampaignActivity; campaign: CampaignRecord } | { ok: false; statusCode: number; error: string } {
  const auth = getCampaignAuthorized(params.campaignId, params.organizerId, params.role);
  if (!auth.ok) return auth;
  const c = auth.campaign;
  const act = c.activities.find((a) => a.id === params.activityId);
  if (!act) return { ok: false, statusCode: 404, error: 'Activity not found.' };

  if (params.patch.scheduledDate !== undefined) {
    const check = validateActivityDateBounds(params.patch.scheduledDate, c.eventDate);
    if (!check.valid) return { ok: false, statusCode: 400, error: check.error };
    act.scheduledDate = params.patch.scheduledDate.trim();
  }
  if (params.patch.stage !== undefined) act.stage = normalizeStage(params.patch.stage);
  if (params.patch.channel !== undefined) act.channel = String(params.patch.channel).trim().slice(0, 40) || act.channel;
  if (params.patch.topic !== undefined) {
    const t = String(params.patch.topic).trim().slice(0, 160);
    if (!t) return { ok: false, statusCode: 400, error: 'Topic cannot be empty.' };
    act.topic = t;
  }
  if (params.patch.description !== undefined) act.description = String(params.patch.description).trim().slice(0, 400);
  if (params.patch.objective !== undefined) act.objective = String(params.patch.objective).trim().slice(0, 200);
  if (params.patch.status !== undefined) {
    const st = String(params.patch.status).toUpperCase();
    if (st !== 'PENDING' && st !== 'COMPLETED') {
      return { ok: false, statusCode: 400, error: 'Activity status must be PENDING or COMPLETED.' };
    }
    act.status = st;
  }

  const nowIso = new Date().toISOString();
  act.updatedAt = nowIso;
  c.activities.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  c.startDate = c.activities[0]?.scheduledDate ?? null;
  c.endDate = c.activities[c.activities.length - 1]?.scheduledDate ?? null;
  c.updatedAt = nowIso;
  return { ok: true, activity: act, campaign: c };
}

export function deleteActivityFromCampaign(params: {
  campaignId: string;
  activityId: string;
  organizerId: string;
  role: string;
}): { ok: true; campaign: CampaignRecord } | { ok: false; statusCode: number; error: string } {
  const auth = getCampaignAuthorized(params.campaignId, params.organizerId, params.role);
  if (!auth.ok) return auth;
  const c = auth.campaign;
  const before = c.activities.length;
  c.activities = c.activities.filter((a) => a.id !== params.activityId);
  if (c.activities.length === before) return { ok: false, statusCode: 404, error: 'Activity not found.' };
  c.startDate = c.activities[0]?.scheduledDate ?? null;
  c.endDate = c.activities[c.activities.length - 1]?.scheduledDate ?? null;
  c.updatedAt = new Date().toISOString();
  return { ok: true, campaign: c };
}

function getWeekStartIst(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00+05:30`);
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

export function buildCalendarViews(campaign: CampaignRecord) {
  const monthly: Record<string, CampaignActivity[]> = {};
  const weekly: Record<string, CampaignActivity[]> = {};
  const daily: Record<string, CampaignActivity[]> = {};

  let pendingCount = 0;
  let completedCount = 0;

  for (const act of campaign.activities) {
    if (act.status === 'COMPLETED') completedCount += 1;
    else pendingCount += 1;

    const monthKey = act.scheduledDate.slice(0, 7);
    const weekKey = getWeekStartIst(act.scheduledDate);
    const dayKey = act.scheduledDate;

    (monthly[monthKey] ||= []).push(act);
    (weekly[weekKey] ||= []).push(act);
    (daily[dayKey] ||= []).push(act);
  }

  return {
    monthly,
    weekly,
    daily,
    statusCounts: {
      total: campaign.activities.length,
      pending: pendingCount,
      completed: completedCount,
    },
    persistenceMode: 'IN_MEMORY_SESSION' as const,
  };
}
